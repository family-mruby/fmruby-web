# rd_engine: RdStage, what a battle shows -- black ground, the
# monsters' fronts in a row and the party's strengths in boxes along the top.
#
# It is a canvas of its own, made when a battle opens and let go when it
# closes, between the map's canvas and the message window's: the map is not
# touched, and shows again as it was. The canvas is a little wider than the
# screen so the shake never bares the map at an edge. The monsters are
# sprites of gfx/monsters.png (64x64 cells) or gfx/big.png (128x128,
# bosses), loaded for each battle. Its little waits (a flash, a blink) are
# the event fiber's (io.sleep).
class RdStage
  W = 426
  H = 240
  SHAKE = 4                      # the most the canvas moves aside
  Z_OFFSET = 2                   # over the map (1), under the window (3)
  MON = 64
  BIG = 128
  MON_COLS = 8                   # cells to a row of monsters.png
  GAP = 16
  MON_Y = 78                     # the top of a row of small monsters
  BIG_Y = 50
  BOX_Y = 4                      # the party's boxes
  BOX_W = 100
  BOX_H = 50
  BOX_GAP = 4
  LINE_H = 14
  CHOICE_W = 110                 # what the choice box of monster names takes at the left

  # sound: the RdSound (the battle's effects and jingles go through here).
  def initialize(app, io, scenario, sound)
    @app = app
    @io = io
    @sc = scenario
    @sound = sound
    @c = nil
    @images = []
    @sprites = []
    @members = nil
  end

  def open(foes, members)
    @members = members
    @c = @app.create_canvas_gfx(width: W + SHAKE * 2, height: H, z_offset: Z_OFFSET)
    @c.set_font(:ja, 12)
    flash(FmrbGfx::WHITE)
    flash(FmrbGfx::BLACK)
    flash(FmrbGfx::WHITE)
    @c.clear(FmrbGfx::BLACK)
    draw_party
    place(foes)
    show
  end

  # A sound effect (RdSound::SE) or a short tune (nil: the battle's tune stops).
  def cue(name) = @sound.se(name)
  def jingle(name) = name ? @sound.jingle(name) : @sound.bgm(nil)

  # Monster i was struck: it blinks.
  def foe_hit(i)
    cue(:hit)
    s = @sprites[i]
    n = 0
    while n < 2
      s.visible = false
      show
      @io.sleep(70)
      s.visible = true
      show
      @io.sleep(70)
      n += 1
    end
  end

  def foe_gone(i)
    @sprites[i].visible = false
    show
  end

  # A member was struck: the strengths change and the screen shakes.
  def party_hit
    cue(:hurt)
    draw_party
    shake = [SHAKE, -SHAKE, 3, -3, 0]
    i = 0
    while i < shake.size
      show(shake[i])
      @io.sleep(30)
      i += 1
    end
  end

  def show_party
    draw_party
    show
  end

  # Let go of the sprites, their pictures and the canvas: the map shows.
  def close
    i = 0
    while i < @sprites.size
      @sprites[i].destroy
      i += 1
    end
    i = 0
    while i < @images.size
      @images[i].destroy
      i += 1
    end
    @sprites = []
    @images = []
    @app.delete_canvas_gfx(@c)
    @c = nil
    @members = nil
  end

  private

  # dx: how far aside (a shake).
  def show(dx = 0)
    @c.present(dx - SHAKE, 0)
  end

  def flash(color)
    @c.clear(color)
    show
    @io.sleep(50)
  end

  # The monsters in a row across the middle (a big one alone).
  def place(foes)
    if foes.size == 1 && foes[0].kind["big"]
      cell = foes[0].kind["cell"]
      s = SpriteInstance.new(@c, image("big.png"), x: SHAKE + (W - BIG) / 2, y: BIG_Y, z: 0)
      s.source_rect = [cell * BIG, 0, BIG, BIG]
      @sprites << s
      return
    end
    img = image("monsters.png")
    # Three leave the choice box (at the left) no room: they sit right of it.
    left = foes.size >= 3 ? CHOICE_W : 0
    x = SHAKE + left + (W - left - foes.size * MON - (foes.size - 1) * GAP) / 2
    i = 0
    while i < foes.size
      cell = foes[i].kind["cell"]
      s = SpriteInstance.new(@c, img, x: x, y: MON_Y, z: i)
      s.source_rect = [(cell % MON_COLS) * MON, (cell / MON_COLS) * MON, MON, MON]
      @sprites << s
      x += MON + GAP
      i += 1
    end
  end

  def image(name)
    path = @sc.gfx(name)
    size = @c.picture_size(path) || raise("rd_engine: cannot read #{path}")
    img = SpriteImage.new(@c, width: size[0], height: size[1],
                          transparent_color: RdView::KEY, use_transparent: true)
    img.load_bmp(path)
    @images << img
    img
  end

  def draw_party
    x = SHAKE + (W - @members.size * BOX_W - (@members.size - 1) * BOX_GAP) / 2
    i = 0
    while i < @members.size
      m = @members[i]
      color = !m.alive? ? FmrbGfx::RED : m.hp * 4 <= m.max_hp ? FmrbGfx::YELLOW : FmrbGfx::WHITE
      @c.fill_round_rect(x, BOX_Y, BOX_W, BOX_H, 5, color)
      @c.fill_round_rect(x + 2, BOX_Y + 2, BOX_W - 4, BOX_H - 4, 4, FmrbGfx::BLACK)
      @c.draw_text(x + 8, BOX_Y + 5, m.name, color)
      @c.draw_text(x + 8, BOX_Y + 5 + LINE_H, "HP #{m.hp}", color)
      @c.draw_text(x + 8, BOX_Y + 5 + LINE_H * 2, "MP #{m.mp}", color)
      tag = m.asleep? ? "眠り" : m.poisoned? ? "毒" : "L#{m.level}"   # what ails it, before its level
      @c.draw_text(x + 60, BOX_Y + 5, tag, color)
      x += BOX_W + BOX_GAP
      i += 1
    end
  end
end
