# rd_engine: a small top-down RPG engine, the one a game made with the RPG
# editor (tools/rpg_editor) runs on. A game is its own app (apps/<id>) that
# lists rd_engine in app_requires and holds only its story (scenario/); its
# .app.rb reads this file and names its app class after RdGameApp:
#
#   begin
#     require "/app/usr/rd_engine/rd_engine"
#   rescue LoadError
#     raise "Needs the RPG engine (rd_engine). Install it from App Store."
#   end
#
#   class MyGameApp < RdGameApp
#   end
#
# What a game may count on (the files, the event words, the save) is
# doc/contract.md; RD_ENGINE_VERSION is this app's app_version.
RD_ENGINE_VERSION = "1.3.4"
RD_ENGINE_DIR = "/app/usr/rd_engine/"
%w[json bin items spells scenario party game save map view window panes walk people script_view event effects battle stage menu shop sound title world].each do |name|
  require RD_ENGINE_DIR + "engine/" + name
end

# The app: the screen and the input. The story is the game's scenario/,
# beside the game's own .app.rb (rd_scenario_dir).
class RdGameApp < FmrbApp
  def on_create
    @gfx.clear(FmrbGfx::BLACK)
    @gfx.present
    @arrow_keys = [FmrbConst::KEY_DOWN, FmrbConst::KEY_UP, FmrbConst::KEY_LEFT, FmrbConst::KEY_RIGHT]
    @ok_keys = [FmrbConst::KEY_ENTER, FmrbConst::KEY_KP_ENTER, FmrbConst::KEY_SPACE, FmrbConst::KEY_Z]
    @cancel_keys = [FmrbConst::KEY_ESC, FmrbConst::KEY_X]
    @held = [false, false, false, false]
    @last_dir = nil      # the arrow pressed last
    @tap = nil           # an arrow pressed since the last call
    @ok = false
    @cancel = false
    @hold_off = false
    @world = RdWorld.new(self, @gfx, RdScenario.new(rd_scenario_dir))
  end

  # The game's scenario directory, ending in "/": scenario/ beside the
  # script the firmware started (/app/usr/<id>/<id>.app.rb).
  def rd_scenario_dir
    path = FmrbApp.script_path.to_s
    i = path.rindex("/")
    (i ? path[0, i + 1] : "") + "scenario/"
  end

  def on_event(ev)
    t = ev[:type]
    return unless t == :key_down || t == :key_up
    code = ev[:scancode]
    d = @arrow_keys.index(code)
    if d
      @held[d] = t == :key_down
      if t == :key_down
        @last_dir = d
        @tap = d         # a press walks a step even if let go at once
        @hold_off = false
      end
    elsif t == :key_down
      @ok = true if @ok_keys.index(code)
      @cancel = true if @cancel_keys.index(code)
    end
  end

  def on_update
    ok = @ok
    cancel = @cancel
    @ok = @cancel = false
    if @world.busy?
      dir = @tap         # in an event, arrows move a choice: a press is one move
      @tap = nil
    else
      dir = @world.walking? ? nil : held_dir   # a press made mid-step waits for its end
    end
    t = Machine.board_millis
    ms = @world.update(t, dir, ok, cancel)
    if @world.settle
      @hold_off = true
      @tap = nil
    end
    ms -= Machine.board_millis - t   # the time this frame took counts toward the wait
    ms < 1 ? 1 : ms
  end

  private

  # The arrow to walk by: the one pressed last if it is still down, else any
  # held. After a change of map or an event the keys held through it do not
  # count (the party would walk straight back out); a new press does.
  def held_dir
    if @tap
      d = @tap
      @tap = nil
      return d
    end
    if @hold_off
      @hold_off = @held[0] || @held[1] || @held[2] || @held[3]
      return nil if @hold_off
    end
    return @last_dir if @last_dir && @held[@last_dir]
    i = 0
    while i < 4
      return i if @held[i]
      i += 1
    end
    nil
  end
end
