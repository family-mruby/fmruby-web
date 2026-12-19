# rd_engine: RdWindow, the message box at the foot of the screen and
# the choice box above it.
#
# Both are drawn on one see-through canvas laid over the map and a battle
# (RdStage), so opening, typing and closing never touch what is below. Text is typed a character at a time;
# RdEventRunner says what to show and when the player read on.
#
#   say(text)    queue text ("\n" breaks a line; long lines wrap)
#   typed?       all of it shown
#   finish_line  show the rest of the line being typed (the player pressed)
#   waiting=     blink the "read on" mark while true
#   clear_text   empty the box, keep it up
#   char_ms=     typing speed (back to CHAR_MS on close)
#   voice=       the voice characters tick in (RdSound::VOICES; nil: the game's)
#   choose(labels) / move(d) / choice / hide_choice
#   choice_left= the choice box at the left (a battle: the monsters are
#                in the middle, the party's boxes along the top); back to
#                the right on close
#   update(now)  type and blink; true when the screen changed
class RdWindow
  KEY = 0x01                     # the canvas's see-through colour
  Z_OFFSET = 3                   # over the map (1) and a battle (2)
  W = 426
  BOX_H = 66                     # the message box
  LINES = 3
  LINE_H = 17
  TEXT_X = 22
  TEXT_Y = 9
  TEXT_W = W - TEXT_X * 2
  CHAR_MS = 30
  BLINK_MS = 300
  MENU_W = 92
  MENU_ROW = 17
  MENU_MAX = 4
  MENU_H = MENU_MAX * MENU_ROW + 14
  H = MENU_H + 2 + BOX_H         # the canvas: the choice box's room, then the message box
  BOX_Y = H - BOX_H
  Y = 240 - H - 4                # where the canvas sits on the screen

  # sound: the RdSound (a character ticks as it appears); voice: the game's
  # voice (RdSound.voice), nil for none.
  def initialize(app, sound, voice)
    @c = app.create_canvas_gfx(width: W, height: H, z_offset: Z_OFFSET, transparent: true, transparent_color: KEY)
    @c.set_font(:ja, 12)
    @shown = false
    @lines = []                  # lines typed, at most LINES (the last may be the one typing)
    @queue = []                  # lines waiting to be typed
    @cur = nil                   # the line being typed
    @pos = 0                     # bytes of it shown
    @t = 0                       # when the next character is due
    @char_ms = CHAR_MS
    @sound = sound
    @base_voice = voice
    @voice = voice
    @waiting = false
    @blink = false
    @labels = nil
    @choice = 0
    @choice_left = false
    @visible = true
    blank
  end

  def open? = @shown

  # ---- the messages ----

  def say(text)
    wrap(text)
    @t = Machine.board_millis if @cur.nil?
  end

  def typed? = @cur.nil? && @queue.empty?

  def finish_line
    @pos = @cur.bytesize if @cur
  end

  def waiting=(on)
    @waiting = on
    @blink = false
  end

  # Empty the box but keep it up (a battle starts each turn afresh).
  def clear_text
    @lines = []
    @queue = []
    @cur = nil
    draw
  end

  # How fast text types: ms a character.
  def char_ms=(ms)
    @char_ms = ms
  end

  # Whose voice the text ticks in (a person's, RdSound.voice); nil: the game's.
  def voice=(v)
    @voice = v.nil? ? @base_voice : v
  end

  def voice = @voice

  def choice_left=(on)
    @choice_left = on
  end

  def close
    @char_ms = CHAR_MS
    @choice_left = false
    @lines = []
    @queue = []
    @cur = nil
    @waiting = false
    @labels = nil
    @shown = false
    blank
  end

  # ---- the choice box ----

  def choose(labels)
    @labels = labels
    @choice = 0
    draw
  end

  def move(d)
    return unless @labels
    @choice = (@choice + d) % @labels.size
    draw
  end

  def choice = @choice

  def hide_choice
    return unless @labels
    @labels = nil
    draw
  end

  # Type what is due by now, blink the mark. True when something was drawn.
  def update(now)
    drew = false
    tick = false
    if @cur.nil? && !@queue.empty?
      start_line(@queue.shift)
      drew = true
    end
    if @cur
      while @cur && now >= @t
        if @pos >= @cur.bytesize
          @cur = nil
          start_line(@queue.shift) unless @queue.empty?
        else
          tick = true unless pause_char?(@cur, @pos)
          @pos = next_char(@cur, @pos)
        end
        @t += @char_ms
        drew = true
      end
      @t = now if @cur.nil?
      @sound.blip(now, @voice) if tick
    elsif @waiting
      b = (now / BLINK_MS) % 2 == 0
      if b != @blink
        @blink = b
        drew = true
      end
    end
    draw if drew
    drew
  end

  private

  def start_line(line)
    @lines.shift if @lines.size >= LINES
    @lines << line
    @cur = line
    @pos = 0
    @shown = true
  end

  # Split text into lines that fit, onto the queue.
  def wrap(text)
    parts = text.split("\n")
    i = 0
    while i < parts.size
      s = parts[i]
      start = 0
      pos = 0
      while pos < s.bytesize
        nxt = next_char(s, pos)
        if nxt - start > 3 && @c.text_width(s.byteslice(start, nxt - start), :ja, 12) > TEXT_W
          @queue << s.byteslice(start, pos - start)
          start = pos
        end
        pos = nxt
      end
      @queue << s.byteslice(start, pos - start)
      i += 1
    end
  end

  # A character that makes no sound as it appears: a space (also U+3000),
  # a comma or a full stop (",." U+3001 U+3002 U+FF0C U+FF0E), the middle
  # dot U+30FB or the ellipsis U+2026. Read by bytes.
  def pause_char?(s, pos)
    b = s.getbyte(pos)
    return b == 0x20 || b == 0x2C || b == 0x2E if b < 0x80
    c = s.getbyte(pos + 1)
    d = s.getbyte(pos + 2)
    if b == 0xE3
      (c == 0x80 && d <= 0x82) || (c == 0x83 && d == 0xBB)    # U+3000-3002, U+30FB
    elsif b == 0xE2
      c == 0x80 && d == 0xA6                                  # U+2026
    elsif b == 0xEF
      c == 0xBC && (d == 0x8C || d == 0x8E)                   # U+FF0C, U+FF0E
    else
      false
    end
  end

  # The byte after the UTF-8 character at pos.
  def next_char(s, pos)
    b = s.getbyte(pos)
    pos + (b < 0x80 ? 1 : b < 0xE0 ? 2 : b < 0xF0 ? 3 : 4)
  end

  def frame(x, y, w, h)
    @c.fill_round_rect(x, y, w, h, 5, FmrbGfx::WHITE)
    @c.fill_round_rect(x + 2, y + 2, w - 4, h - 4, 4, FmrbGfx::BLACK)
  end

  def draw
    @c.fill_rect(0, 0, W, H, KEY)
    if @shown
      frame(0, BOX_Y, W, BOX_H)
      i = 0
      while i < @lines.size
        s = @lines[i]
        s = s.byteslice(0, @pos) if s.equal?(@cur)
        @c.draw_text(TEXT_X, BOX_Y + TEXT_Y + i * LINE_H, s, FmrbGfx::WHITE)
        i += 1
      end
      @c.draw_text(W / 2 - 6, H - 14, "▼", FmrbGfx::WHITE) if @cur.nil? && @waiting && @blink
    end
    draw_choice if @labels
    @c.present(0, Y)
    show(@shown || !@labels.nil?)
  end

  # An empty window is hidden, so the screen does not blend it in each
  # frame while walking.
  def show(on)
    return if on == @visible
    @visible = on
    @c.set_visible(on)
  end

  # Empty and hidden. It is emptied first: when it shows again, the screen
  # may show what was last presented for a frame before the new drawing.
  def blank
    @c.fill_rect(0, 0, W, H, KEY)
    @c.present(0, Y)
    show(false)
  end

  # Right-aligned just above the message box (left-aligned in a battle).
  def draw_choice
    h = @labels.size * MENU_ROW + 14
    w = MENU_W                   # wider for long names (a monster's)
    i = 0
    while i < @labels.size
      lw = @c.text_width(@labels[i], :ja, 12) + 36
      w = lw if lw > w
      i += 1
    end
    x = @choice_left ? 8 : W - w - 8
    y = BOX_Y - 2 - h
    frame(x, y, w, h)
    i = 0
    while i < @labels.size
      ty = y + 7 + i * MENU_ROW
      @c.draw_text(x + 10, ty, "▶", FmrbGfx::WHITE) if i == @choice
      @c.draw_text(x + 26, ty, @labels[i], FmrbGfx::WHITE)
      i += 1
    end
  end
end
