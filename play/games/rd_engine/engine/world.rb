# rd_engine: RdWorld, walking the maps -- the party, the map it is
# on, its people, doors, chests, events and monsters, and the drawing of it all.
#
# The app hands it the player's keys each frame (update); it walks, talks,
# opens and runs events (RdEventRunner), opens the menu (cancel), and says
# how soon to call again. It starts at the title (RdTitle, over the title
# map drifting by), and goes back there after the ending.
class RdWorld
  FRAME_MS = 34                  # while anything moves or types: over the compositor's 33 ms,
                                 # so each frame is composited once
  IDLE_MS = 50                   # standing: how soon a key is noticed
  ANIM_MS = 260                  # everyone marks time, a foot at a time
  LEAD_X = 205                   # where the leader's square is on the screen
  LEAD_Y = 112
  OPPOSITE = [RdWalk::UP, RdWalk::DOWN, RdWalk::RIGHT, RdWalk::LEFT]
  NOTHING = proc { say "特に変わったものはない。" }
  GRACE = 4                      # steps on a map before monsters can turn up
  PAN_MS = 60                    # the title's map moves a pixel this often
  WOKE = "……無事に目を覚ました。\nお金が半分になっている。"
  SHAKE = 3                      # px the view moves aside in a shake
  SHAKE_MS = 50

  attr_reader :shop, :sound, :effects

  def spells = @sc.spells
  def items = @sc.items

  def initialize(app, gfx, scenario)
    @sc = scenario
    @game = RdGame.new(scenario.members, scenario.home)
    @save = RdSave.new("/home/" + app.app_handle_name + ".save.json")
    @settings = RdSave.new("/home/" + app.app_handle_name + ".settings.json")
    set = @settings.read
    @sound = RdSound.new(app, gfx, scenario.dir, set.nil? || set["sound"] != false)
    @view = RdView.new(app, gfx, scenario)
    @window = RdWindow.new(app, @sound, RdSound.voice(scenario.voice))
    @runner = RdEventRunner.new(@window, RdPanes.new(app), @game, self, @sound)
    @stage = RdStage.new(app, @runner, scenario, @sound)
    @effects = RdEffects.new(app, @runner)
    @shake_x = 0
    common(scenario)
    @shop = RdShop.new(@runner, @game, scenario.items, self)
    @fighting = false
    @people = nil
    @party = []
    @walk = RdWalk.new(0)
    @clock = 0
    @anim = -1
    @want_ok = false
    @want_menu = false
    @settle = false
    @to_title = false
    @arrive_after = false
    @arrive_next = false
    title
  end

  # An event is running: arrows move its choice, not the party.
  def busy? = @runner.running?

  # The party is mid-step (a new step waits for it).
  def walking? = @walk.moving?

  # True once after the party came onto a map or an event ended: keys held
  # through it should not walk (the app waits for them to be let go).
  def settle
    s = @settle
    @settle = false
    s
  end

  # dir: an arrow (walking: held; in an event: just pressed) or nil; ok,
  # cancel: pressed since the last call. Returns ms until the next call.
  def update(now, dir, ok, cancel)
    @sound.tick(now)
    played(now)
    stepped = false
    if @runner.running?
      @runner.ok if ok
      @runner.cancel if cancel
      @runner.move(dir == RdWalk::UP ? -1 : 1) if dir == RdWalk::UP || dir == RdWalk::DOWN
      @runner.side(dir == RdWalk::LEFT ? -1 : 1) if dir == RdWalk::LEFT || dir == RdWalk::RIGHT
      @dirty = true if @runner.update(now)
      unless @runner.running?   # an event, a battle or the menu is over: a pause
        @settle = true
        after_event
        GC.start
      end
    else
      @want_ok ||= ok
      @want_menu ||= cancel
      @clock += FRAME_MS          # the walk's clock: a frame is FRAME_MS, however long it took
      if @walk.update(@clock)
        stepped = true            # the next step (a key still held) starts next frame: no idle wait
        arrived
      end
      unless @walk.moving? || @runner.running? || @arrive_next
        if @want_menu
          @want_menu = @want_ok = false
          @runner.start(proc { menu })
        elsif @want_ok
          @want_ok = false
          interact
        elsif dir
          try_step(dir, @clock)
        end
      end
    end
    return FRAME_MS if @fighting   # the battle draws itself
    if @titling
      draw_title(now)
      return FRAME_MS
    end
    @dirty = true if @people.update(now, @walk, @runner.running?)
    anim = (now / ANIM_MS) % 2
    # stepped: the frame a step ends on shows the party on its new square. Left
    # out, that frame presented nothing and the next one (the next step's
    # first) moved 4 px after 68 ms: a hitch on every square of a held walk.
    if @walk.moving? || stepped || anim != @anim || @dirty
      @anim = anim
      @dirty = false
      draw(now)
    end
    start_arrive if @arrive_next   # the new map is on the screen now
    @walk.moving? || @runner.running? || stepped ? FRAME_MS : IDLE_MS
  end

  # Go to the map named, at its own (x, y) or its place x (a Symbol), facing
  # dir (for RdScript#warp). arrive: that map's arrive runs once the event
  # is over (the last warp of an event decides).
  def warp(name, x, y, dir, arrive = false)
    go_to(@sc.map_index(name), x, y, dir)
    @arrive_after = arrive ? true : false
  end

  # The party's place, in the map's own coordinates (for the save and the inn).
  def where
    {"map" => @sc.map_name(@map.index), "x" => @walk.xs[0] - @map.pad_x,
     "y" => @walk.ys[0] - @map.pad_y, "dir" => RdWalk::DIR_NAMES.key(@walk.dirs[0])}
  end

  # The person of this id leaves the map (for RdScript#leave).
  def leave(id)
    @people.leave(id.to_sym)
    @dirty = true
  end

  # The member of this id joins the party (for RdScript#join): the person
  # of the same id on this map walks off with it. The new RdMember.
  def join(id)
    m = @sc.member(id)
    @game.join(m)
    @walk.grow
    @party << @view.person(@sc.look_row(m.look))
    @people.leave(id.to_sym)
    @dirty = true
    m
  end

  # The title until the player starts, then the game from the start or the
  # save (for RdScript#title_screen, in the event's fiber).
  def title_screen
    d = @save.read
    if RdTitle.new(@runner, @sc, @sound, @settings).run(!d.nil?) == RdTitle::CONTINUE
      @game.load(d, @sc.items, proc { @sc.members }) { |id| @sc.find_member(id) }
      s = d["where"]
    else
      @game.reset(@sc.members, @sc.home)
      s = @sc.start
    end
    d = nil
    @titling = false
    make_party
    go_to(@sc.map_index(s["map"]), s["x"], s["y"], RdWalk::DIR_NAMES[s["dir"]])
    @arrive_after = true          # the map's arrive runs once the title's event is over
  end

  # The credits, then back to the title (for RdScript#ending).
  def ending
    RdTitle.new(@runner, @sc, @sound, @settings).credits
    @to_title = true
  end

  # The map's tune again (after a jingle).
  def resume_music
    @sound.bgm(@tune)
  end

  # The menu (for RdScript#menu, in the event's fiber).
  def menu = RdMenu.new(@runner, @game, @sc.items, self).run

  # A dungeon: a map whose events file says where its way `outside` is.
  def dungeon? = !@outside.nil?

  # Out of the dungeon, to the way outside (the spell ヌケミチ).
  def leave_dungeon
    o = @outside
    go_to(@sc.map_index(o[0]), o[1], o[2], o[3] && RdWalk::DIR_NAMES[o[3]])
    @arrive_after = true if o[4]  # outside ..., arrive: true: once the spell is over
  end

  # Back where the party last stayed (the spell カエリミチ, and a wipe-out).
  def return_home
    h = @game.home
    go_to(@sc.map_index(h["map"]), h["x"], h["y"], RdWalk::DIR_NAMES[h["dir"]])
  end

  def save_game
    @game.count_up("saves")
    @save.write(@game.save(where))
    puts "rd_engine: saved"
  end

  # Fight the monsters of these ids (for RdScript#battle, in the event's
  # fiber): RdBattle::WON, FLED, or LOST -- then the party wakes at home and
  # the event stops (RdWipedOut).
  def battle(ids, boss)
    kinds = ids.map { |id| @sc.monster(id) }
    @fighting = true
    @sound.bgm(boss ? :boss : :battle)
    voice = @runner.voice
    @runner.voice = nil          # the battle's lines tick in the game's voice
    @runner.choice_left = true   # the battle's choices at the left
    result = RdBattle.new(@game, @runner, @stage, kinds, boss, @sc.items, @sc.spells).run
    @runner.choice_left = false
    @runner.voice = voice
    @game.count_up("battles")
    @game.count_up("wins") if result == RdBattle::WON
    @game.count_up("escapes") if result == RdBattle::FLED
    home if result == RdBattle::LOST   # under the battle, so the old map does not flash
    resume_music
    @stage.close
    @fighting = false
    @dirty = true
    @runner.char_ms = RdWindow::CHAR_MS
    @runner.clear
    @countdown = calm
    if result == RdBattle::LOST
      @runner.say(WOKE)
      raise RdWipedOut
    end
    result
  end

  private

  # The title over the title map, which drifts by (the party is not on it).
  def title
    @titling = true
    @effects.clear
    @shake_x = 0
    @party.each { |p| p.destroy }
    @party = []
    @walk = RdWalk.new(0)
    show_map(@sc.map_index(@sc.title_map))
    @people = RdPeople.new(@view, @map, [])
    @title_y = (@map.height * RdView::TILE - RdView::H) / 2
    @pan_x = -1
    @runner.start(proc { title_screen })
  end

  # After an event: the title, or the map's own event once the title's is over.
  def after_event
    if @to_title
      @to_title = false
      title
    elsif @arrive_after
      @arrive_after = false
      @arrive_next = true if @arrive
    end
  end

  # The map's arrive event, once the frame that shows the new map is drawn:
  # its balloons, moves and waits are placed on that map's view and seen.
  def start_arrive
    @arrive_next = false
    @runner.start(@arrive, arrive_owner) if @arrive && !@runner.running?
  end

  # The map pans to and fro under the title.
  def draw_title(now)
    span = @map.width * RdView::TILE - RdView::W
    t = (now / PAN_MS) % (span * 2)
    x = t < span ? t : span * 2 - t
    return if x == @pan_x
    @pan_x = x
    @view.look_at(x, @title_y)
    @view.show
  end

  # A sprite and a place in the line for each member.
  def make_party
    @party.each { |p| p.destroy }
    party = @game.party
    @walk = RdWalk.new(party.size)
    @party = party.map { |m| @view.person(@sc.look_row(m.look)) }
  end

  # Load map index with its opened doors and chests (and nothing on it yet).
  def show_map(index)
    @people&.destroy
    @people = nil
    @map = nil
    @searches = @steps = @chests = @encounters = @encounter = @outside = @arrive = @tune = nil
    GC.start
    @map = RdMap.new(index, @sc.map_path(index))
    @view.map = @map
  end

  # Go to map index's (x, y) in its own coordinates, facing dir. x may be
  # the name of a place of that map (a Symbol; y nil), looked up once the
  # map is read; dir nil: the place's own.
  def go_to(index, x, y, dir)
    show_map(index)
    unless x.is_a?(Integer)
      pl = @map.place(x.to_s) || raise("rd_engine: #{@sc.map_name(index)} has no place #{x}")
      x = pl[0]
      y = pl[1]
      dir = pl[2] if dir.nil?
    end
    dir = RdWalk::KEEP if dir.nil?
    opened = @game.opened(index)
    i = 0
    while i < opened.size
      @map.open(opened[i] % @map.width, opened[i] / @map.width)
      i += 1
    end
    load_events(@sc.events(index))
    @sound.bgm(@tune)
    sq = @map.to_square(x, y)
    @walk.enter(@map, sq[0], sq[1], dir)
    @encounter = zone(x, y)
    @countdown = @encounter ? GRACE + calm : 0
    puts "rd_engine: map #{@sc.map_name(index)} (#{x}, #{y})"
    @dirty = true
    @settle = true
    @want_ok = false
    @want_menu = false
    @arrive_next = true if @arrive && !@runner.running?   # started once the map is drawn
  end

  # The map's people (but not those who walk with the party now), chests,
  # searches and steps, in squares.
  def load_events(dsl)
    list = []
    @chests = []
    @searches = []
    @steps = []
    if dsl
      i = 0
      while i < dsl.people.size
        p = dsl.people[i]
        unless @game.member?(p[0].to_s) || (p[7] && @game.flag?(p[7])) || (p[8] && !@game.flag?(p[8]))
          sq = @map.to_square(p[2], p[3])
          list << [@sc.look_row(p[1]), sq[0], sq[1], p[4], p[5], p[6], p[0], p[9]]
        end
        i += 1
      end
      squares(dsl.chests, @chests)
      squares(dsl.searches, @searches)
      squares(dsl.steps, @steps)
      @encounters = dsl.foes
      @outside = dsl.way_out
      @arrive = dsl.on_arrive
      @tune = dsl.tune
    end
    @people = RdPeople.new(@view, @map, list)
  end

  # Copy [x, y, ...] entries to out with x, y turned into squares.
  def squares(from, out)
    i = 0
    while i < from.size
      e = from[i].dup
      sq = @map.to_square(e[0], e[1])
      e[0] = sq[0]
      e[1] = sq[1]
      out << e
      i += 1
    end
  end

  # The entry of list on square (x, y), or nil.
  def find(list, x, y)
    i = 0
    while i < list.size
      e = list[i]
      return e if e[0] == x && e[1] == y
      i += 1
    end
    nil
  end

  def try_step(dir, now)
    x = @walk.ahead_x(dir)
    y = @walk.ahead_y(dir)
    if @people.at(x, y)
      @walk.face(dir)
      @dirty = true
      return
    end
    r = @walk.step(dir, now)
    if r.is_a?(Array)
      go_to(r[0], r[1], r[2], r[3])
    elsif r == :blocked
      @dirty = true
      open_door(x, y) if @map.door?(x, y)
    end
  end

  # The leader's step ended: an exit, or a spot that runs when stepped on.
  def arrived
    @game.count_up("steps")
    poison_step
    x = @walk.xs[0]
    y = @walk.ys[0]
    ex = @map.exit_at(x, y)
    if ex
      go_to(ex[0], ex[1], ex[2], ex[3])
      return
    end
    e = find(@steps, x, y)
    if e
      @runner.start(e[2], spot_owner("step", e))
    else
      was = @encounter
      @encounter = zone(x - @map.pad_x, y - @map.pad_y)
      return unless @encounter

      # Walking in from squares where nothing turns up: a fresh count, and
      # this step is not counted, so the first step into an area or a
      # region is never a battle.
      unless was
        @countdown = calm
        return
      end
      @countdown -= 1
      if @countdown <= 0
        ids = foes
        @runner.start(proc { battle(*ids) })
      end
    end
  end

  # Walking, the poisoned lose 1 HP a step -- but never the last one.
  def poison_step
    party = @game.party
    i = 0
    while i < party.size
      m = party[i]
      m.hp -= 1 if m.poisoned? && m.hp > 1
      i += 1
    end
  end

  # The monsters met at the map's (x, y): the first encounter whose area and
  # region hold it (one without an area holds every square, one without a
  # region every region), or nil.
  def zone(x, y)
    list = @encounters
    return nil unless list
    i = 0
    while i < list.size
      a = list[i][3]
      r = list[i][4]
      if (a.nil? || (x >= a[0] && y >= a[1] && x <= a[2] && y <= a[3])) && (r.nil? || @map.region(x, y) == r)
        return list[i]
      end
      i += 1
    end
    nil
  end

  # The region of the square the leader stands on (player.region).
  def region_here = @map.region(@walk.xs[0] - @map.pad_x, @walk.ys[0] - @map.pad_y)

  # Steps until the next monsters: about @encounter's every, on average.
  def calm = @encounter ? 1 + rand(@encounter[0] * 2 - 1) : 0

  # The ids of 1 to most monsters of this map's list.
  def foes
    list = @encounter[1]
    n = 1 + rand(@encounter[2])
    ids = []
    while ids.size < n
      ids << list[rand(list.size)]
    end
    ids
  end

  # The party fell: it wakes at home with everyone well and half the gold.
  def home
    i = 0
    while i < @game.party.size
      @game.party[i].restore
      i += 1
    end
    @game.gold /= 2
    return_home
    draw(Machine.board_millis)
  end

  # The action key: talk to whoever is in front (or behind the counter in
  # front), open a chest there, or look at the square in front, then the one
  # underfoot.
  def interact
    x = @walk.ahead_x
    y = @walk.ahead_y
    i = @people.at(x, y)
    if i.nil? && @map.counter?(x, y)
      i = @people.at(x + x - @walk.xs[0], y + y - @walk.ys[0])
    end
    if i
      @people.face(i, OPPOSITE[@walk.dirs[0]])
      @dirty = true
      b = @people.block(i)
      @runner.start(b || NOTHING, b && person_owner(i), b && @people.voice(i))
    elsif @map.chest?(x, y)
      open_chest(x, y)
    else
      e = find(@searches, x, y) || find(@searches, @walk.xs[0], @walk.ys[0])
      @runner.start(e ? e[2] : NOTHING, e && spot_owner("search", e))
    end
  end

  def open_door(x, y)
    key = @sc.key_item
    if @map.locked?(x, y) && !@game.has?(key)
      @runner.start(proc { say "鍵がかかっている。" })
      return
    end
    locked = @map.locked?(x, y)
    @sound.se(:door)
    opened(x, y)
    @runner.start(proc { say "#{key}で扉を開けた。" }) if locked
  end

  def open_chest(x, y)
    e = find(@chests, x, y)
    @sound.se(:chest)
    opened(x, y)
    if e.nil? || (e[2].nil? && e[3] == 0)
      text = "宝箱を開けた。\nしかし、空っぽだった。"
    elsif e[2]
      @game.give(e[2])
      text = "宝箱を開けた。\n#{e[2]}を手に入れた！"
    else
      @game.gold += e[3]
      text = "宝箱を開けた。\n#{e[3]}ゴールドを手に入れた！"
    end
    @runner.start(proc { say text })
  end

  # Open the door or chest on square (x, y), and remember it for this map.
  def opened(x, y)
    @map.open(x, y)
    @game.opened(@map.index) << y * @map.width + x
    @view.refresh(x, y)
    @dirty = true
  end

  public

  # ---- for RdScript's verbs, in the event's fiber ----

  # Everyone fell outside a battle (RdScript#hurt): the party wakes at home
  # as after a lost battle, and the event stops.
  def fall
    home
    @dirty = true
    @runner.say(WOKE)
    raise RdWipedOut
  end

  # The person of id (a Symbol) on this map, or nil.
  def person(id) = @people.find(id.to_sym)

  # Walk the person of id a square each way of dirs (names), waiting for
  # each step; a blocked way only turns it.
  def move_person(id, dirs)
    i = person(id) or return
    k = 0
    while k < dirs.size
      d = RdWalk::DIR_NAMES[dirs[k].to_s] || raise(ArgumentError, "rd_engine: no direction #{dirs[k]}")
      @people.step(i, d, Machine.board_millis, @walk)
      @dirty = true
      @runner.sleep(RdPeople::STEP_MS + FRAME_MS)
      k += 1
    end
  end

  def turn_person(id, dir)
    i = person(id) or return
    @people.face(i, RdWalk::DIR_NAMES[dir.to_s] || raise(ArgumentError, "rd_engine: no direction #{dir}"))
    @dirty = true
  end

  # The person of id faces the party's leader.
  def face_party(id)
    i = person(id) or return
    dx = @walk.xs[0] - @people.x(i)
    dy = @walk.ys[0] - @people.y(i)
    d = if dx.abs > dy.abs then dx < 0 ? RdWalk::LEFT : RdWalk::RIGHT
        else dy < 0 ? RdWalk::UP : RdWalk::DOWN
        end
    @people.face(i, d)
    @dirty = true
  end

  # A balloon over the person of id (:player: the leader).
  def balloon(id, kind)
    if id.to_s == "player"
      x = @walk.px(0, @clock)
      y = @walk.py(0, @clock)
    else
      i = person(id) or return
      x = @people.x(i) * RdView::TILE
      y = @people.y(i) * RdView::TILE
    end
    @effects.balloon(kind, x - @view.view_x + RdView::TILE / 2, y - @view.view_y - (RdView::PERSON_H - RdView::TILE))
  end

  # The view shakes side to side for about ms.
  def shake(ms)
    n = ms / SHAKE_MS
    n = 2 if n < 2
    k = 0
    while k < n
      @shake_x = k.even? ? SHAKE : -SHAKE
      @dirty = true
      @runner.sleep(SHAKE_MS)
      k += 1
    end
    @shake_x = 0
    @dirty = true
  end

  # A tune instead of the map's (nil: the map's again).
  def tune(name)
    if name
      @sound.bgm(name)
    else
      resume_music
    end
  end

  # The game is over: dark, the words, then the title (the event stops).
  def game_over
    @runner.hush
    @effects.fade_out
    @runner.panes.card(["", "", "", "", "GAME OVER"])
    @runner.wait_key
    @to_title = true
    raise RdWipedOut
  end

  def save_menu = RdMenu.new(@runner, @game, @sc.items, self).save_menu

  private

  # scenario/events/common.rb: methods every event can call (they become
  # RdScript's).
  def common(sc)
    src = sc.common
    RdScript.class_eval(&eval("proc do\n" + src + "\nend")) if src
  end

  # ---- what an event belongs to (RdScript's `me`): [id, key, x, y] ----
  # The key names it in the save (its first run, its own records): the
  # map's name and the person's id or the place.

  def person_owner(i)
    id = @people.id(i)
    [id, "#{map_name}/#{id}", @people.x(i) - @map.pad_x, @people.y(i) - @map.pad_y]
  end

  # kind: "search" or "step"; e: its entry, in squares.
  def spot_owner(kind, e)
    x = e[0] - @map.pad_x
    y = e[1] - @map.pad_y
    place = "#{kind}_#{x}_#{y}"
    ["#{map_name}_#{place}".to_sym, "#{map_name}/#{place}", x, y]
  end

  def arrive_owner
    w = where
    ["#{map_name}_arrive".to_sym, "#{map_name}/arrive", w["x"], w["y"]]
  end

  def map_name = @sc.map_name(@map.index)

  # Count the time played (not at the title). A long gap (the app
  # paused) counts as one frame.
  def played(now)
    last = @last_now
    @last_now = now
    return if @titling || last.nil?
    ms = now - last
    @game.play(ms > 1000 || ms < 0 ? FRAME_MS : ms)
  end

  # now: the real time (the people's steps); the party is placed by @clock.
  def draw(now)
    t0 = Machine.board_millis
    c = @clock
    @view.look_at(@walk.px(0, c) - LEAD_X + @shake_x, @walk.py(0, c) - LEAD_Y)
    i = @walk.size - 1
    while i >= 0
      @view.place(@party[i], @walk.px(i, c), @walk.py(i, c), @walk.dirs[i] * 2 + @anim, @walk.size - i)
      i -= 1
    end
    @people.draw(now, @anim)
    @view.show
    t = Machine.board_millis - t0
    puts "rd_engine: draw #{t} ms" if t > 20
  end
end
