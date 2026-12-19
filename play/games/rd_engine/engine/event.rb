# rd_engine: events -- the people, chests and spots of a map, written
# in the scenario language (scenario/events/<map>.rb), and running them.
#
#   person :guard, look: "Soldier-Red", at: [9, 12], dir: :up do
#     say "兵士「ようこそ。」"
#   end
#   person :girl, look: "Archer-Purple", at: [4, 6], walk: 2 do ... end
#   person :guard, look: "Soldier-Blue", at: [9, 4], gone: :gate_open do ... end
#                                      # not there once the flag is set
#   person :ghost, look: "Mage-Red", at: [3, 3], appear: :night do ... end
#                                      # there only once the flag is set
#   person :elder, look: "Mage-Blue", at: [5, 5], voice: :low do ... end
#                                      # its talk ticks in this voice
#                                      # (RdSound::VOICES, :none: silent;
#                                      # without it, game.json's "voice")
#   chest at: [2, 2], item: "銅の鍵"
#   chest at: [13, 2], gold: 120
#   search at: [16, 5] do ... end      # the action key on or before it
#   step at: [9, 13] do ... end        # walking onto it
#   encounter every: 20, foes: [:jelly, :bat], most: 3
#                                      # monsters met on this map: about once
#                                      # in `every` steps, 1 to `most` of them
#   encounter every: 18, foes: [:bee], area: [0, 0, 20, 10]
#                                      # ... in the rectangle (x0, y0)-(x1, y1);
#                                      # the first one the party stands in counts
#   encounter every: 18, foes: [:bee], region: 2
#                                      # ... on the squares painted region 2
#                                      # (src/maps/<map>.txt, --- regions);
#                                      # with area: too, both must hold (1.3.0)
#   outside :field, 8, 22, :down       # a dungeon: where ヌケミチ leads (and
#                                      # カエリミチ cannot be cast in it)
#   outside :field, :lair_gate         # ... to a named place of the map
#                                      # (src/maps/<map>.txt: place NAME X Y
#                                      # [DIR]), facing its way unless a
#                                      # direction is written
#   outside :field, :lair_gate, arrive: true
#                                      # ... and that map's arrive runs there
#                                      # (1.2.0)
#   arrive do ... end                  # runs on entering the map on foot (not
#                                      # when an event or a spell moved the party,
#                                      # unless its warp or outside says arrive: true)
#   music :field                       # the map's tune (scenario/sounds/field.fmsq)
#
# Places are the map's own coordinates, or (warp, outside) a named place of
# the map gone to. walk: how far from home a person
# wanders (0: stands). The blocks run with an RdScript as self, from the top
# down, in a Fiber: say waits for the player to read on, ask / choose for
# an answer (see RdScript).

# What a map's events file is evaluated with: it collects the map's events
# as plain data (RdWorld places them).
class RdMapDsl
  attr_reader :people, :chests, :searches, :steps, :foes, :way_out, :on_arrive, :tune

  def initialize
    @people = []                 # [id, look, x, y, dir, walk, block, gone, appear, voice]
    @chests = []                 # [x, y, item or nil, gold]
    @searches = []               # [x, y, block]
    @steps = []                  # [x, y, block]
    @foes = nil                  # what `encounter` said: [[every, [monster id, ...], most, area, region], ...]
    @way_out = nil               # what `outside` said: [map, x, y, dir, arrive] or
                                 # [map, place (a Symbol), nil, dir or nil, arrive]
    @on_arrive = nil
    @tune = nil                  # what `music` said: a scenario/sounds name
  end

  def music(name)
    @tune = name
  end

  def arrive(&block)
    @on_arrive = block
  end

  def outside(map, x, y = nil, dir = nil, arrive: false)
    @way_out = if x.is_a?(Symbol)
                 [map.to_s, x, nil, y && y.to_s, arrive]
               else
                 [map.to_s, x, y, (dir || :down).to_s, arrive]
               end
  end

  def encounter(every:, foes:, most: 3, area: nil, region: nil)
    (@foes ||= []) << [every, foes.map { |f| f.to_s }, most, area, region]
  end

  def person(id, look:, at:, dir: :down, walk: 0, gone: nil, appear: nil, voice: nil, &block)
    d = RdWalk::DIR_NAMES[dir.to_s] || raise(ArgumentError, "rd_engine: #{id}: no direction #{dir}")
    v = voice.nil? ? nil : (voice.to_s == "none" ? :none : RdSound.voice(voice))
    @people << [id, look, at[0], at[1], d, walk, block, gone&.to_s, appear&.to_s, v]
  end

  def chest(at:, item: nil, gold: 0)
    @chests << [at[0], at[1], item, gold]
  end

  def search(at:, &block)
    @searches << [at[0], at[1], block]
  end

  def step(at:, &block)
    @steps << [at[0], at[1], block]
  end
end

# What an event's block runs with: its words, in three kinds.
#
# Reading the game (views, script_view.rb; nothing here changes it):
#   party                  the members in walking order: party.size,
#                          party.leader, party[:id] (nil when not in it),
#                          party.include?(:id), party.ids, each / map /
#                          any? / all? / count
#   party[:id], party.leader
#                          id name level hp max_hp mp max_mp exp next_exp
#                          power armor speed alive? asleep? poisoned?
#                          equipped?("name") equip (names) knows?("spell")
#   bag                    bag["薬草"] (how many, 0 when none),
#                          bag.has?("薬草"), bag.items, bag.size
#   money                  the gold the party has
#   player                 map (a Symbol), x, y, facing (:up ..), in?(:map),
#                          region (the square's painted region, 0: none; 1.3.0)
#   stats                  steps battles wins escapes play_time (seconds) saves
#   me                     the event running: id, x, y, first_time?, self[:a]
#   rand(n)                Ruby's own: 0 to n - 1
#
# Plain values, written through the views (they go in the save):
#   flags[:f] = true / false        (flags[:f] reads it)
#   vars[:v] = n, vars[:v] += n     whole numbers; vars[:v] is 0 until written
#   me.self[:a] = true / false / n  the event's own record (nil until written)
#
# me.first_time? is true for the whole of an event's first run: the event
# is noted as run when it starts, so "if me.first_time?" picks the first
# talk however the event ends (a person's event is its id on its map;
# a search, step or arrive is its map and place).
#
# Verbs (they do something; some wait for the player):
#   say "text"             show it; wait until the player reads on
#   ask "text"             show it with はい / いいえ: true or false
#   choose "text", "a", .. show it with the options: the index chosen
#   set :f  clear :f       a flag on / off (the same as flags[:f] = ..)
#   give "item"  take "item"  gold(n)   (n < 0 pays)
#   warp :map, x, y, :dir  go to another map (the event goes on there)
#   warp :map, :place      ... to a named place of it, facing its way (a
#                          direction after the name wins)
#   warp :map, :place, arrive: true
#                          ... and that map's arrive runs once this event is
#                          over (either form; 1.2.0)
#   join :id               a member (members.json) joins the party, as strong
#                          as its weakest; the person of that id on the map goes
#                          with it (a person whose id walks in the party is
#                          not put on its map)
#   leave :id              the person of that id on this map goes away (until
#                          the map is entered again: pair it with gone:)
#   battle :id, .. [boss: true]
#                          fight these monsters (a boss cannot be fled):
#                          true if won. A wipe-out ends the event there.
#   shop "薬草", ..    a shop selling these (buy and sell)
#   inn 5                  an inn: gold a person for the night; it becomes
#                          where the party wakes after a wipe-out
#   church                 bring the fallen back, for gold
#   recover                everyone standing gets HP and MP back (for nothing)
#   ending                 the credits, then the title (the event's last word)
#
#   wait ms                nothing for ms (this and the screen's verbs below
#                          close the message box first)
#   balloon :id, :surprise a balloon over the person (:player: the leader, me:
#                          this event's person) -- :surprise :question :music
#                          :heart :anger :silence :sweat (RdEffects)
#   move :id, :up, :left ..
#                          the person walks a square each way (a blocked way
#                          only turns it); me for this event's person
#   turn :id, :left        the person faces that way; face_player: this
#                          event's person faces the party
#   fade_out / fade_in     the screen to black and back (the window still shows)
#   shake [ms]  flash      the screen shakes / flashes white
#   se :name               a sound effect (RdSound::SE)
#   bgm :name / bgm        a tune instead of the map's / the map's again
#   heal :id, n            HP back to a member standing (:all: everyone)
#   hurt :id, n            HP away (:all: everyone); one at 0 falls, and if
#                          all fall the party wakes at home (as a lost battle)
#   exp :id, n             experience (:all: everyone standing); levels gained
#                          are shown as after a battle
#   level_up :id           up one level (:all: everyone standing), shown
#   learn :id, "spell"     the member knows the spell from now on (saved)
#   equip :id, "name"      the member wears it (a gift: the bag is not asked);
#                          what was in its place goes into the bag
#   number "text", max: 99 the player picks a number 0..max: it
#   pick_item "text"       the player picks a thing from the bag: its name,
#                          or nil (cancelled, or the bag is empty)
#   game_over              dark, GAME OVER, then the title (the event's last word)
#   save_menu              the save screen of the menu
#
# Methods written in scenario/events/common.rb become this class's: every
# event can call them.
class RdScript
  def initialize(runner, game, world)
    @runner = runner
    @game = game
    @world = world
    @party = RdPartyView.new(game)
    @bag = RdBagView.new(game)
    @flags = RdFlagsView.new(game)
    @vars = RdVarsView.new(game)
    @me = RdMeView.new(game)
    @player = RdPlayerView.new(world)
    @stats = RdStatsView.new(game)
  end

  # An event starts: owner is [id, key, x, y] (RdWorld) or nil (the
  # engine's own events: the menu, a chest, a battle on the way).
  def begin_event(owner)
    @me.set(owner, owner ? @game.first_run(owner[1]) : false)
  end

  def party = @party
  def bag = @bag
  def money = @game.gold
  def flags = @flags
  def vars = @vars
  def me = @me
  def player = @player
  def stats = @stats

  def say(text) = @runner.say(text)
  def ask(text) = @runner.choose(text, ["はい", "いいえ"], 1) == 0
  def choose(text, *labels) = @runner.choose(text, labels, nil)

  def set(name) = @game.set_flag(name.to_s, true)
  def clear(name) = @game.set_flag(name.to_s, false)
  def give(item) = @game.give(item)
  def take(item) = @game.take(item)

  def gold(amount)
    @game.gold += amount
  end

  def leave(id) = @world.leave(id)

  def join(id)
    m = @world.join(id.to_s)
    say "#{m.name}が仲間に加わった！"
  end

  def warp(map, x, y = nil, dir = :keep, arrive: false)
    if x.is_a?(Symbol)           # a named place; y is the direction, if any
      @world.warp(map.to_s, x, nil, y.nil? ? nil : RdWalk::DIR_NAMES[y.to_s], arrive)
    else
      @world.warp(map.to_s, x, y, dir == :keep ? RdWalk::KEEP : RdWalk::DIR_NAMES[dir.to_s], arrive)
    end
  end

  def battle(*ids, boss: false)
    @world.battle(ids.map { |id| id.to_s }, boss) == RdBattle::WON
  end

  def shop(*goods) = @world.shop.shop(goods)
  def inn(price) = @world.shop.inn(price)
  def church = @world.shop.church

  # The game's end: the credits roll, then the title (the event's last word).
  def ending = @world.ending
  def title_screen = @world.title_screen

  # The showing verbs close the message box first: what was said is read.
  def wait(ms)
    @runner.hush
    @runner.sleep(ms)
  end

  def balloon(id, kind)
    @runner.hush
    @world.balloon(who(id), kind)
  end

  def move(id, *dirs)
    @runner.hush
    @world.move_person(who(id), dirs)
  end

  def turn(id, dir) = @world.turn_person(who(id), dir)
  def face_player = @world.face_party(@me.id)

  def fade_out
    @runner.hush
    @world.effects.fade_out
  end

  def fade_in
    @runner.hush
    @world.effects.fade_in
  end

  def shake(ms = 400)
    @runner.hush
    @world.shake(ms)
  end

  def flash
    @runner.hush
    @world.effects.flash
  end

  def se(name)
    raise ArgumentError, "rd_engine: no sound effect #{name}" unless RdSound::SE[name.to_sym]
    @world.sound.se(name.to_sym)
  end

  def bgm(name = nil) = @world.tune(name && name.to_s)

  def heal(id, n)
    list = members(id)
    i = 0
    while i < list.size
      list[i].heal(n) if list[i].alive?
      i += 1
    end
  end

  def hurt(id, n)
    list = members(id)
    i = 0
    while i < list.size
      list[i].hurt(n) if list[i].alive?
      i += 1
    end
    @world.fall unless @game.alive?
  end

  def exp(id, n)
    list = members(id)
    i = 0
    while i < list.size
      m = list[i]
      if m.alive? || id.to_s != "all"
        m.exp += n
        grown(m)
      end
      i += 1
    end
  end

  def level_up(id)
    list = members(id)
    i = 0
    while i < list.size
      m = list[i]
      need = m.next_exp
      if need && (m.alive? || id.to_s != "all")
        m.exp = need if m.exp < need
        grown(m)
      end
      i += 1
    end
  end

  def learn(id, spell) = member(id).learn(spell)

  def equip(id, item)
    @world.items.slot(item) || raise(ArgumentError, "rd_engine: #{item} is not worn")
    old = member(id).wear(item)
    @game.give(old) if old
  end

  def number(text, max: 99) = @runner.number(text, max)

  def pick_item(text)
    bag = @game.bag
    return nil if bag.empty?
    labels = []
    i = 0
    while i < bag.size
      labels << [bag[i][0], bag[i][1]]
      i += 1
    end
    @runner.show(text)
    list = @runner.panes.list(PICK_X, PICK_Y, PICK_W, labels, nil, rows: 5)
    k = @runner.pick(list)
    @runner.panes.remove(list)
    @runner.hush
    k < 0 ? nil : bag[k][0]
  end

  def game_over = @world.game_over
  def save_menu = @world.save_menu

  def recover
    party = @game.party
    i = 0
    while i < party.size
      party[i].restore if party[i].alive?
      i += 1
    end
  end
  def menu = @world.menu

  PICK_X = 220                   # where pick_item's list stands
  PICK_Y = 20
  PICK_W = 190

  private

  # The members an id means: :all is the whole party.
  def members(id)
    return @game.party if id.to_s == "all"
    [member(id)]
  end

  def member(id)
    list = @game.party
    s = id.to_s
    i = 0
    while i < list.size
      return list[i] if list[i].id == s
      i += 1
    end
    raise ArgumentError, "rd_engine: #{id} is not in the party"
  end

  # me (the view) means this event's person.
  def who(id) = id.is_a?(RdMeView) ? id.id : id

  # Levels gained since the experience changed, shown as after a battle.
  def grown(m)
    jingled = false
    while m.level_up
      unless jingled
        @world.sound.jingle(:level)
        jingled = true
      end
      say "#{m.name}はレベル#{m.level}に上がった！"
      spells = @world.spells.learnt_at(m.id, m.level)
      i = 0
      while i < spells.size
        say "#{m.name}は#{spells[i]["name"]}を覚えた！"
        i += 1
      end
    end
    @world.resume_music if jingled
  end
end

# Raised in an event's fiber when the party was wiped out: the event stops.
class RdWipedOut < StandardError
end

# Runs one event at a time in a Fiber. The app passes the player's keys in
# (ok, move, cancel) and calls update every frame.
class RdEventRunner
  PAUSE_MS = 350                 # a line of a battle stays this long once typed

  attr_reader :panes

  # sound: the RdSound (a choice clicks as its cursor moves).
  def initialize(window, panes, game, world, sound)
    @window = window
    @panes = panes
    @sound = sound
    @script = RdScript.new(self, game, world)
    @fiber = nil
    @wait = nil                  # :read (say), :typing (before a choice), :choice,
                                 # :pause (a line that goes on by itself), :sleep,
                                 # :pick (a list of RdPanes), :key (any key)
    @pane = nil
    @cancel_to = nil
    @due = nil
  end

  def running? = !@fiber.nil?

  # owner: what the event belongs to, for `me` (RdWorld#owner), or nil;
  # voice: the voice its text ticks in (a person's), nil for the game's.
  def start(block, owner = nil, voice = nil)
    @window.voice = voice
    @script.begin_event(owner)
    @fiber = Fiber.new do
      begin
        @script.instance_eval(&block)
      rescue RdWipedOut
      end
      nil
    end
    go(nil)
  end

  # ---- the player ----

  def ok
    case @wait
    when :read, :pause
      if @window.typed?
        go(nil)
      else
        @window.finish_line
      end
    when :typing then @window.finish_line
    when :choice
      @sound.se(:ok)
      go(@window.choice)
    when :pick
      if @pane.size > 0 && @pane.enabled?(@pane.index)
        @sound.se(:ok)
        go(@pane.index)
      end
    when :key then go(nil)
    when :number
      @sound.se(:ok)
      go(@num)
    end
  end

  # Left or right (d: -1 or 1): a number being picked goes by tens.
  def side(d)
    return unless @wait == :number
    @sound.se(:move)
    set_number(@num + d * 10)
  end

  def move(d)
    case @wait
    when :number
      @sound.se(:move)
      set_number(@num - d)
    when :choice
      @sound.se(:move)
      @window.move(d)
    when :pick
      @sound.se(:move)
      @pane.move(d)
    end
  end

  def cancel
    case @wait
    when :choice
      if @cancel_to
        @sound.se(:back)
        go(@cancel_to)
      end
    when :pick
      @sound.se(:back)
      go(-1)
    when :key then go(nil)
    end
  end

  # Type and blink; go on once a choice's question is shown. True when the
  # screen changed.
  def update(now)
    drew = @window.update(now)
    if @wait == :typing && @window.typed?
      @wait = :choice
      @window.choose(@labels)
      drew = true
    elsif @wait == :pause && @window.typed?
      @due ||= now + PAUSE_MS
      go(nil) if now >= @due
    elsif @wait == :sleep
      @due ||= now + @sleep_ms
      go(nil) if now >= @due
    end
    drew
  end

  # ---- for RdScript, inside the fiber ----

  def say(text)
    @window.say(text)
    @window.waiting = true
    wait(:read)
  end

  # cancel_to: the index cancel answers (nil: cannot cancel).
  def choose(text, labels, cancel_to)
    @window.say(text)
    @labels = labels
    @cancel_to = cancel_to
    wait(:typing)
  end

  # Show text in an emptied box and go on at once (a prompt over a list
  # being picked from).
  def show(text)
    @window.clear_text
    @window.say(text)
  end

  # Show text; go on by itself a moment after it is typed (or on a press).
  def pause(text)
    @window.say(text)
    wait(:pause)
  end

  # Pick from a list pane (RdPanes#list): the index, or -1 when cancelled.
  def pick(pane)
    @pane = pane
    @panes.active = pane
    i = wait(:pick)
    @panes.active = nil
    @pane = nil
    i
  end

  # A number 0..max picked with the arrows (up and down by one, left and
  # right by ten), text shown above it.
  def number(text, max)
    show(text)
    @num = 0
    @num_max = max
    @num_pane = @panes.text(NUM_X, NUM_Y, NUM_W, [""])
    set_number(0)
    n = wait(:number)
    @panes.remove(@num_pane)
    @num_pane = nil
    hush
    n
  end

  # Wait for the action or cancel key (after showing something).
  def wait_key = wait(:key)

  # Close the message box (the event goes on).
  def hush = @window.close

  # Wait ms, showing nothing new.
  def sleep(ms)
    @sleep_ms = ms
    wait(:sleep)
  end

  def clear = @window.clear_text

  # The voice text ticks in (RdWindow#voice=; nil: the game's).
  def voice = @window.voice
  def voice=(v)
    @window.voice = v
  end

  def char_ms=(ms)
    @window.char_ms = ms
  end

  # The choice box at the left (true in a battle) or the right.
  def choice_left=(on)
    @window.choice_left = on
  end

  private

  NUM_X = 318                    # the number's box, above the message box's right
  NUM_Y = 124
  NUM_W = 96

  # Up past max goes round to 0, down past 0 to max; by tens it stops at the ends.
  def set_number(n)
    if n > @num_max
      n = @num == @num_max ? 0 : @num_max
    elsif n < 0
      n = @num == 0 ? @num_max : 0
    end
    @num = n
    @num_pane.lines = [["▲▼", n.to_s]]
  end

  def wait(what)
    @wait = what
    Fiber.yield
  end

  def go(value)
    fiber = @fiber
    return unless fiber
    @wait = nil
    @due = nil
    @window.waiting = false
    @window.hide_choice if @labels
    @labels = nil
    fiber.resume(value)
    return unless @fiber.equal?(fiber) && !fiber.alive?
    @fiber = nil
    @window.close
    @panes.close
  end
end
