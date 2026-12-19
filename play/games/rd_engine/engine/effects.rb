# rd_engine: RdEffects, what an event does to the screen -- fading
# out and in, a flash, and a balloon over someone's head.
#
# The fade and the flash are a see-through canvas of their own over the
# map, under the message window (so a line can be said in the dark), made
# when wanted and let go when the screen is clear again. A fade is drawn as
# blinds closing a row at a time (the screen has no half-see-through
# colour). A balloon is a little canvas of its own over the person, a
# glyph in a white frame (no new pictures). Their waits are the event
# fiber's (io.sleep).
class RdEffects
  KEY = 0x01
  W = 426
  H = 240
  Z_OFFSET = 2                   # over the map (1), under the window (3)
  BLIND = 8                      # rows a blind covers
  FADE_MS = 40                   # a row of every blind this often
  FLASH_MS = 80
  BALLOON_MS = 900
  BALLOON_W = 20
  BALLOON_H = 18
  # The balloons: what each shows.
  BALLOONS = { surprise: "！", question: "？", music: "♪", heart: "♥", anger: "怒", silence: "…", sweat: "汗" }

  def initialize(app, io)
    @app = app
    @io = io
    @c = nil
    @dark = false
  end

  def dark? = @dark

  def fade_out
    return if @dark
    canvas
    k = 0
    while k < BLIND
      y = k
      while y < H
        @c.fill_rect(0, y, W, 1, FmrbGfx::BLACK)
        y += BLIND
      end
      @c.present(0, 0)
      @io.sleep(FADE_MS)
      k += 1
    end
    @dark = true
  end

  def fade_in
    return unless @dark
    k = BLIND - 1
    while k >= 0
      y = k
      while y < H
        @c.fill_rect(0, y, W, 1, KEY)
        y += BLIND
      end
      @c.present(0, 0)
      @io.sleep(FADE_MS)
      k -= 1
    end
    @dark = false
    clear
  end

  # The screen white for a moment (black again after, if it was dark).
  def flash
    canvas
    @c.fill_rect(0, 0, W, H, FmrbGfx::WHITE)
    @c.present(0, 0)
    @io.sleep(FLASH_MS)
    if @dark
      @c.fill_rect(0, 0, W, H, FmrbGfx::BLACK)
      @c.present(0, 0)
    else
      clear
    end
  end

  # A balloon of kind (BALLOONS) with its foot at screen (x, y), for a while.
  def balloon(kind, x, y)
    glyph = BALLOONS[kind.to_sym] || raise(ArgumentError, "rd_engine: no balloon #{kind}")
    b = @app.create_canvas_gfx(width: BALLOON_W, height: BALLOON_H, z_offset: Z_OFFSET, transparent: true,
                               transparent_color: KEY)
    b.set_font(:ja, 12)
    b.fill_rect(0, 0, BALLOON_W, BALLOON_H, KEY)
    b.fill_round_rect(0, 0, BALLOON_W, BALLOON_H - 2, 4, FmrbGfx::BLACK)
    b.fill_round_rect(1, 1, BALLOON_W - 2, BALLOON_H - 4, 3, FmrbGfx::WHITE)
    b.fill_rect(BALLOON_W / 2 - 1, BALLOON_H - 3, 3, 3, FmrbGfx::WHITE)
    b.draw_text(4, 2, glyph, FmrbGfx::BLACK)
    b.present(x - BALLOON_W / 2, y - BALLOON_H)
    @io.sleep(BALLOON_MS)
    @app.delete_canvas_gfx(b)
  end

  # Let the canvas go (the title, a new game).
  def clear
    @dark = false
    return unless @c
    @app.delete_canvas_gfx(@c)
    @c = nil
  end

  private

  def canvas
    return if @c
    @c = @app.create_canvas_gfx(width: W, height: H, z_offset: Z_OFFSET, transparent: true, transparent_color: KEY)
    @c.fill_rect(0, 0, W, H, KEY)
  end
end
