# rd_engine: RdTitle, the title screen, the opening and the credits.
#
# Like the menu, it runs from the top down in an event's fiber (RdWorld
# starts it), on the panes over the map: the map drifts by under the title.
# The words are the scenario's (game.json "title", "subtitle", "opening",
# "credits").
class RdTitle
  NEW = 0
  CONTINUE = 1
  SOUND = 2
  TITLE_Y = 44
  LIST_W = 112
  LIST_Y = 132
  SCROLL_MS = 30                 # the credits rise a pixel this often
  HOLD_MS = 2500                 # and stop this long on their last line

  # runner: the RdEventRunner; sc: the RdScenario; sound: the RdSound;
  # settings: the RdSave the sound's on/off is kept in.
  def initialize(runner, sc, sound, settings)
    @io = runner
    @panes = runner.panes
    @sc = sc
    @sound = sound
    @settings = settings
  end

  # The title until the player starts: NEW (after the opening) or CONTINUE.
  # saved: whether there is a save to go on from.
  def run(saved)
    @sound.bgm(:title)
    title = @panes.title(@sc.title, @sc.subtitle, TITLE_Y)
    list = @panes.list((RdPanes::W - LIST_W) / 2, LIST_Y, LIST_W,
                       ["初めから", "続きから", sound_label], [true, saved, true])
    list.move(1) if saved
    while true
      i = @io.pick(list)
      break if i == NEW || i == CONTINUE
      if i == SOUND
        @sound.on = !@sound.on
        @settings.write({"sound" => @sound.on})
        list.set_label(SOUND, sound_label)
      end
    end
    opening(title, list) if i == NEW
    i
  end

  # The lines rise over black until the last is in the middle, then the
  # end; back to the title after a key.
  def credits
    @sound.bgm(:ending)
    card = @panes.card(@sc.credits)
    first = card.top - RdPanes::H
    last = card.top + card.height - (RdPanes::H + RdPaneCard::LINE) / 2   # the last line in the middle
    t0 = Machine.board_millis
    s = first
    while s < last           # by the clock: a frame takes longer than a pixel
      card.scroll = s
      @io.sleep(SCROLL_MS)
      s = first + (Machine.board_millis - t0) / SCROLL_MS
    end
    card.scroll = last
    @io.sleep(HOLD_MS)
    card.scroll = 0
    card.lines = ["終わり"]
    @io.wait_key
  end

  private

  def sound_label = @sound.on ? "音: あり" : "音: なし"

  # The story so far, a page at a time on black (the title goes under it).
  def opening(title, list)
    pages = @sc.opening
    card = @panes.card(pages[0])
    @panes.remove(list)
    @panes.remove(title)
    i = 0
    while i < pages.size
      card.lines = pages[i]
      @io.wait_key
      i += 1
    end
  end
end
