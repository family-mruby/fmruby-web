# rd_engine: battles, seen from the front.
#
# RdBattle#run plays one battle from start to end inside an event's fiber
# (RdEventRunner): it asks each member for a command through the choice box,
# then everyone acts, quickest first, each action told in the message box.
# What the screen shows (the monsters, the party's strengths) is RdStage's.
#
# A round: each member able to act chooses 戦う (and which monster),
# 呪文 (a spell, and on whom), 道具 (a tool from the bag, and for whom)
# or 逃げる. 逃げる is tried at once: on success the battle ends; on failure
# only the monsters act that round. A boss cannot be fled.
# Monsters strike, or now and then use one of their skills (spells.json).
# A sleeper loses its turns until it wakes (waking takes a turn too); the
# poisoned lose HP at the end of each round. Sleep ends with the battle.

# One monster in a battle.
class RdFoe
  attr_reader :kind, :hp
  attr_accessor :label           # its name, with A, B, .. if there are more of its kind
  attr_accessor :sleep           # rounds it sleeps on (0: awake)

  def initialize(kind)
    @kind = kind
    @hp = kind["hp"]
    @label = kind["name"]
    @sleep = 0
  end

  def name = @kind["name"]
  def max_hp = @kind["hp"]
  def power = @kind["power"]
  def armor = @kind["armor"]
  def speed = @kind["speed"]
  def alive? = @hp > 0
  def asleep? = @sleep > 0

  def hurt(n)
    @hp -= n
    return if @hp > 0
    @hp = 0
    @sleep = 0
  end

  def heal(n)
    n = max_hp - @hp if @hp + n > max_hp
    @hp += n
    n
  end
end

class RdBattle
  WON = 0
  FLED = 1
  LOST = 2
  CHAR_MS = 15                   # battle text types faster than talk
  COMMANDS = ["戦う", "呪文", "道具", "逃げる"]
  FIGHT = 0
  SPELL = 1
  TOOL = 2
  RUN = 3
  SHOWN = 4                      # the choice box's room (spells, tools)
  BACK = -1                      # what cancel answers in a choice
  LETTERS = ["A", "B", "C", "D"]
  STATS = ["HP", "MP", "力", "守り", "速さ"]

  attr_reader :foes

  # io: the RdEventRunner (say, pause, choose, clear); stage: an RdStage (or
  # anything with its methods); kinds: the monsters' monsters.json entries.
  # items: RdItems; spells: RdSpells.
  def initialize(game, io, stage, kinds, boss, items, spells)
    @game = game
    @items = items
    @spells = spells
    @io = io
    @stage = stage
    @members = game.party
    @boss = boss
    @foes = []
    i = 0
    while i < kinds.size
      @foes << RdFoe.new(kinds[i])
      i += 1
    end
    name_foes
  end

  # Fight it out: WON, FLED or LOST.
  def run
    @io.char_ms = CHAR_MS
    @stage.open(@foes, @members)
    @io.pause(@foes.size == 1 ? "#{@foes[0].label}が現れた！" : "魔物の群れが現れた！")
    result = fight
    i = 0
    while i < @members.size
      @members[i].sleep = 0
      i += 1
    end
    result
  end

  private

  def fight
    while true
      orders = ask_orders
      if orders.nil?             # 逃げる
        return FLED if try_run
        orders = []
      end
      result = play(orders)
      return finish(result) if result
    end
  end

  # A, B, .. after the names of kinds met more than once.
  def name_foes
    i = 0
    while i < @foes.size
      f = @foes[i]
      same = @foes.select { |o| o.kind.equal?(f.kind) }
      f.label = f.name + LETTERS[same.index(f)] if same.size > 1
      i += 1
    end
  end

  def label(who) = who.is_a?(RdMember) ? who.name : who.label
  def able?(m) = m.alive? && !m.asleep?

  # Each member able to act is asked in turn; cancel goes back one.
  # Returns [[member, order], ...] -- an order is [:fight, foe],
  # [:spell, spell, on whom], [:tool, tool, member] or [:sleep] (a sleeper)
  # -- or nil when 逃げる was chosen.
  def ask_orders
    orders = Array.new(@members.size)
    i = next_member(-1)
    while i
      m = @members[i]
      @io.clear
      c = @io.choose("#{m.name}はどうする？", COMMANDS, BACK)
      if c == BACK
        back = prev_member(i)
        i = back if back
      elsif c == RUN
        return nil
      else
        o = case c
            when FIGHT
              f = ask_target
              f && [:fight, f]
            when SPELL then ask_spell(m)
            else ask_tool
            end
        if o
          orders[i] = o
          i = next_member(i)
        end
      end
    end
    list = []
    i = 0
    while i < @members.size
      m = @members[i]
      list << [m, orders[i] || [:sleep]] if m.alive?
      i += 1
    end
    list
  end

  # The monster to aim at, or nil if the player went back.
  def ask_target
    living = @foes.select { |f| f.alive? }
    return living[0] if living.size == 1
    labels = living.map { |f| f.label }
    c = @io.choose("どれを狙う？", labels, BACK)
    c == BACK ? nil : living[c]
  end

  # The member to help, or nil if the player went back.
  def ask_member
    names = @members.map { |m| m.name }
    w = @io.choose("誰に使う？", names, BACK)
    w == BACK ? nil : @members[w]
  end

  # [:spell, spell, on whom (nil: a side, or nobody)], or nil.
  def ask_spell(m)
    known = m.spells
    list = []
    i = 0
    while i < known.size && list.size < SHOWN
      list << known[i] if RdSpells.battle?(known[i])
      i += 1
    end
    if list.empty?
      @io.pause("#{m.name}は呪文を覚えていない！")
      return nil
    end
    c = @io.choose("どの呪文を使う？", list.map { |s| s["name"] }, BACK)
    return nil if c == BACK
    s = list[c]
    if m.mp < s["mp"]
      @io.pause("MPが足りない！")
      return nil
    end
    return [:spell, s, nil] unless RdSpells.aimed?(s)
    to = s["kind"] == "heal" || s["kind"] == "cure" ? ask_member : ask_target
    to && [:spell, s, to]
  end

  # [:tool, tool, member to use it on], or nil if there is none or the
  # player went back.
  def ask_tool
    tools = []
    i = 0
    while i < @game.bag.size && tools.size < SHOWN
      tools << @game.bag[i][0] if @items.tool?(@game.bag[i][0])
      i += 1
    end
    if tools.empty?
      @io.pause("使える道具を持っていない！")
      return nil
    end
    t = @io.choose("どれを使う？", tools, BACK)
    return nil if t == BACK
    to = ask_member
    to && [:tool, tools[t], to]
  end

  def next_member(i)
    i += 1
    while i < @members.size
      return i if able?(@members[i])
      i += 1
    end
    nil
  end

  def prev_member(i)
    i -= 1
    while i >= 0
      return i if able?(@members[i])
      i -= 1
    end
    nil
  end

  # True if the party got away.
  def try_run
    @io.clear
    lead = @members.find { |m| m.alive? }
    @io.pause("#{lead.name}たちは逃げ出した！")
    if @boss
      @io.pause("しかしこの相手からは逃げられない！")
      return false
    end
    chance = 50 + (average_speed(@members) - average_speed(@foes)) * 4
    if rand(100) < chance.clamp(15, 90)
      @stage.cue(:run)
      return true
    end
    @io.pause("しかし逃げきれなかった！")
    false
  end

  # One round: everyone acts, quickest first, then poison bites. WON or LOST
  # when it is over, else nil.
  def play(orders)
    queue = []
    i = 0
    while i < orders.size
      queue << [orders[i][0], orders[i][1], initiative(orders[i][0])]
      i += 1
    end
    i = 0
    while i < @foes.size
      f = @foes[i]
      n = f.alive? ? f.kind["acts"] || 1 : 0     # a boss may act twice a round
      while n > 0
        queue << [f, nil, initiative(f)]
        n -= 1
      end
      i += 1
    end
    queue = queue.sort_by { |e| -e[2] }
    i = 0
    while i < queue.size
      who = queue[i][0]
      if who.alive?
        @io.clear
        if who.asleep?
          doze(who)
        elsif who.is_a?(RdMember)
          act(who, queue[i][1])
        else
          foe_turn(who)
        end
        return WON unless @foes.any? { |f| f.alive? }
        return LOST unless @game.alive?
      end
      i += 1
    end
    poison_bites
    @game.alive? ? nil : LOST
  end

  def act(m, o)
    case o[0]
    when :fight then strike(m, aim(o[1]))
    when :spell then cast(m, o[1], o[2])
    when :tool then use_tool(m, o[1], o[2])
    end
  end

  def initiative(who) = who.speed + rand(who.speed / 2 + 4)

  # The foe chosen, or the first one standing if it fell already.
  def aim(foe)
    foe.alive? ? foe : @foes.find { |f| f.alive? }
  end

  # A sleeper's turn: it sleeps on, or wakes.
  def doze(who)
    who.sleep -= 1
    @stage.show_party if who.is_a?(RdMember)
    @io.pause(who.asleep? ? "#{label(who)}は眠っている。" : "#{label(who)}は目を覚ました！")
  end

  # A member strikes a monster.
  def strike(m, foe)
    @io.pause("#{m.name}の攻撃！")
    unless hits?(m, foe)
      @io.pause("ミス！　#{foe.label}はひらりとかわした！")
      return
    end
    n = damage(m.power, foe.armor)
    if n == 0
      @io.pause("#{foe.label}にダメージを与えられない！")
      return
    end
    harm(foe, n)
  end

  def use_tool(m, tool, to)
    @io.pause("#{m.name}は#{tool}を使った！")
    unless @game.take(tool)
      @io.pause("しかし#{tool}はもうなかった！")
      return
    end
    it = @items[tool]
    it["cure"] ? remedy(to) : mend(to, it["heal"])
  end

  # A spell or a monster's skill, on target (nil: a whole side, or none).
  def cast(who, s, target)
    member = who.is_a?(RdMember)
    @stage.cue(:spell)
    @io.pause(label(who) + (s["line"] || "は#{s["name"]}を唱えた！"))
    if member
      if who.mp < s["mp"]
        @io.pause("しかしMPが足りない！")
        return
      end
      who.mp -= s["mp"]
      @stage.show_party
    end
    other = member ? @foes : @members
    own = member ? @members : @foes
    case s["kind"]
    when "hurt" then each_on(s, target, other) { |t| harm(t, RdSpells.roll(s)) }
    when "heal"                  # on all: only the hurt are named
      each_on(s, target, own) { |t| mend(t, RdSpells.roll(s)) unless s["all"] && t.hp == t.max_hp }
    when "sleep" then each_on(s, target, other) { |t| lull(t, s["chance"]) }
    when "cure" then remedy(target)
    when "poison" then venom(who, target, s["chance"])
    end
  end

  # Yield each one a spell falls on: a side's standing, or the one aimed at
  # (the first foe standing if it fell; a fallen member, to say so).
  def each_on(s, target, side)
    if s["all"]
      list = side.select { |t| t.alive? }
    elsif target.alive? || target.is_a?(RdMember)
      list = [target]
    else
      list = [side.find { |t| t.alive? }]
    end
    i = 0
    while i < list.size
      yield list[i] if list[i].alive? || list[i].is_a?(RdMember)
      i += 1
    end
  end

  # n damage to a monster or a member.
  def harm(t, n)
    if t.is_a?(RdFoe)
      @stage.foe_hit(@foes.index(t))
      t.hurt(n)
      @io.pause("#{t.label}に#{n}のダメージ！")
      return if t.alive?
      @stage.foe_gone(@foes.index(t))
      @io.pause("#{t.label}を倒した！")
    else
      t.hurt(n)
      @stage.party_hit
      @io.pause("#{t.name}は#{n}のダメージを受けた！")
      @io.pause("#{t.name}は倒れた！") unless t.alive?
    end
  end

  def mend(t, n)
    unless t.alive?
      @io.pause("しかし#{label(t)}は倒れている！")
      return
    end
    n = t.heal(n)
    @stage.cue(:heal)
    @stage.show_party if t.is_a?(RdMember)
    @io.pause("#{label(t)}のHPが#{n}回復した！")
  end

  def remedy(m)
    if !m.alive?
      @io.pause("しかし#{m.name}は倒れている！")
    elsif m.cure
      @stage.cue(:heal)
      @stage.show_party
      @io.pause("#{m.name}の毒が消えた！")
    else
      @io.pause("#{m.name}は毒に冒されていない。")
    end
  end

  def lull(t, chance)
    if (@boss && t.is_a?(RdFoe)) || t.asleep? || rand(100) >= chance
      @io.pause("#{label(t)}には効かなかった！")
      return
    end
    t.sleep = 2 + rand(3)
    @stage.show_party if t.is_a?(RdMember)
    @io.pause("#{label(t)}は眠ってしまった！")
  end

  # A monster's turn: a skill now and then, else a blow.
  def foe_turn(foe)
    s = skill(foe)
    if s.nil?
      @io.pause("#{foe.label}の攻撃！")
      blow(foe, foe_target)
    elsif s["kind"] == "heal"
      cast(foe, s, foe)
    else
      cast(foe, s, RdSpells.aimed?(s) ? foe_target : nil)
    end
  end

  # The skill foe uses this turn, or nil. A healing one only when hurt.
  def skill(foe)
    list = foe.kind["skills"]
    return nil unless list
    i = 0
    while i < list.size
      if rand(100) < list[i][1]
        s = @spells[list[i][0]]
        return s unless s["kind"] == "heal" && foe.hp * 2 > foe.max_hp
      end
      i += 1
    end
    nil
  end

  # A monster strikes a member: true if it did damage.
  def blow(foe, m)
    unless hits?(foe, m)
      @io.pause("#{m.name}はひらりと身をかわした！")
      return false
    end
    n = damage(foe.power, m.armor)
    if n == 0
      @io.pause("#{m.name}はダメージを受けなかった！")
      return false
    end
    harm(m, n)
    true
  end

  # A poisonous bite.
  def venom(foe, m, chance)
    return unless blow(foe, m) && m.alive? && !m.poisoned? && rand(100) < chance
    m.poison
    @stage.show_party
    @io.pause("#{m.name}は毒に冒された！")
  end

  # The end of a round: the poisoned lose a tenth of their HP.
  def poison_bites
    i = 0
    while i < @members.size
      m = @members[i]
      if m.alive? && m.poisoned?
        n = m.max_hp / 10
        n = 1 if n < 1
        @io.clear
        m.hurt(n)
        @stage.party_hit
        @io.pause("#{m.name}は毒で#{n}のダメージを受けた！")
        @io.pause("#{m.name}は倒れた！") unless m.alive?
      end
      i += 1
    end
  end

  def hits?(a, d) = rand(100) < (88 + (a.speed - d.speed) * 2).clamp(60, 98)

  # About power - armor / 2, halved and a little uneven; a weak blow does 0 or 1.
  def damage(power, armor)
    base = power - armor / 2
    return rand(2) if base < 2
    base / 2 + rand(base / 4 + 1)
  end

  # Mostly the ones in front: the leader is struck four times as often as
  # the last.
  def foe_target
    total = 0
    i = 0
    while i < @members.size
      total += @members.size - i if @members[i].alive?
      i += 1
    end
    r = rand(total)
    i = 0
    while i < @members.size
      if @members[i].alive?
        r -= @members.size - i
        return @members[i] if r < 0
      end
      i += 1
    end
    @members[0]
  end

  def finish(result)
    if result == WON
      win
    else
      @stage.jingle(nil)
      @stage.cue(:fall)
      @io.clear
      @io.say("#{@members[0].name}たちは全滅してしまった……")
    end
    result
  end

  # Experience is shared among those standing; the gold goes to the purse.
  def win
    exp = 0
    gold = 0
    i = 0
    while i < @foes.size
      exp += @foes[i].kind["exp"]
      gold += @foes[i].kind["gold"]
      i += 1
    end
    living = @members.select { |m| m.alive? }
    share = (exp + living.size - 1) / living.size
    @game.gold += gold
    lines = ["魔物たちをやっつけた！", "それぞれ#{share}ポイントの経験値を得た！",
             "#{gold}ゴールドを手に入れた！"]
    i = 0
    while i < living.size
      m = living[i]
      m.exp += share
      while (gains = m.level_up)
        lines << "#{m.name}はレベル#{m.level}に上がった！"
        lines << gains_text(gains)
        @spells.learnt_at(m.id, m.level).each { |s| lines << "#{m.name}は#{s["name"]}を覚えた！" }
      end
      i += 1
    end
    @stage.jingle(:win)
    @io.clear
    leveled = false
    i = 0
    while i < lines.size - 1
      if lines[i].include?("レベル") && !leveled
        leveled = true
        @stage.jingle(:level)
      end
      @io.pause(lines[i])
      @stage.show_party if lines[i].include?("レベル")
      i += 1
    end
    @io.say(lines[-1])
  end

  def gains_text(gains)
    parts = []
    i = 0
    while i < gains.size
      parts << "#{STATS[i]}+#{gains[i]}" if gains[i] > 0
      i += 1
    end
    parts.join(" ")
  end

  def average_speed(list)
    sum = 0
    n = 0
    i = 0
    while i < list.size
      if list[i].alive?
        sum += list[i].speed
        n += 1
      end
      i += 1
    end
    n == 0 ? 0 : sum / n
  end
end
