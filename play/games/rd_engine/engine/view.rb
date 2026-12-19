# rd_engine: RdView, the map on the screen and the people on it.
#
# The map is drawn on a canvas of its own, a ring a square bigger than the
# screen each way: RdRing stamps only the squares that come into sight and
# set_viewport slides the shown part over the ring, so walking redraws almost
# nothing. People are sprites on that canvas, placed relative to the view.
#
# A frame is: look_at (stamp the squares coming into sight), place the
# people, show (present the ring if stamped, slide the viewport, present).
# The screen's compositor (firmware display_local) composites a couple of ms
# after the last present it got, so the ring's present goes out in show, with
# the screen's: presented in look_at, it was composited alone while the people
# were placed (a whole composite, 20 ms on an ESP32-P4, that the frame's own
# present then waited behind). A composite caught mid-frame still shows the
# last frame whole (new squares are on the hidden side), never the map slid
# with the people still where they were.
#
# See-through pixels of the baked PNGs load as RGB332 0x01 (tools/rgb332.rb),
# so every image here is keyed on KEY.
class RdView
  TILE = 16
  W = 426
  H = 240
  RING_W = W / TILE + 4          # 30 squares: the 28 the screen can touch and a margin each side
  RING_H = H / TILE + 3          # 18: the 16 it can touch and a margin above and below
  PERSON_W = 16
  PERSON_H = 24                  # a person's head pokes up to 8 px above the square
  FRAMES = 8                     # cells of a look: down, up, left, right; two steps each
  KEY = 0x01

  attr_reader :view_x, :view_y

  # app: the FmrbApp (it makes the canvas); gfx: its own, presented to
  # composite the screen.
  def initialize(app, gfx, scenario)
    @gfx = gfx
    @sc = scenario
    @canvas = app.create_canvas_gfx(width: RING_W * TILE, height: RING_H * TILE)
    @sheets = []
    # Every look is a row of chars.png; a person shows one cell of it.
    path = scenario.gfx("chars.png")
    @chars = SpriteImage.new(@canvas, width: PERSON_W * FRAMES, height: TileSheet.picture_height(path),
                             transparent_color: KEY, use_transparent: true)
    @chars.load_bmp(path)
    @ring = nil
    @stamped = false               # squares stamped since the ring's last present
    @view_x = 0
    @view_y = 0
  end

  # Show another map: the whole view is stamped on the next show.
  def map=(map)
    @ring = RdRing.new(map.tiles, sheet(map.tileset), RING_W, RING_H)
  end

  # The view's top-left goes to map pixel (x, y) at the next show: stamp
  # the squares that come into sight (people placed after this are placed
  # for this view).
  def look_at(x, y)
    @view_x = x
    @view_y = y
    @stamped = true if @ring.ensure_view(x, y, W, H)
  end

  # Square (x, y) of the map changed (a door or chest opened): stamp it
  # again on the next look_at.
  def refresh(x, y)
    @ring.invalidate(x, y)
  end

  # Slide the viewport to the view and composite the screen (after the
  # people were placed).
  def show
    if @stamped
      @stamped = false
      @canvas.present(0, 0)
    end
    @canvas.set_viewport(@view_x % (RING_W * TILE), @view_y % (RING_H * TILE), W, H)
    @gfx.present
    # The squares about to come into sight, out of sight now: presented with
    # the next frame's present, so this one goes out on time.
    @stamped = true if @ring.ahead
  end

  # A sprite for a person of the given look, out of sight until placed
  # (which sets its z).
  def person(look_row)
    # Far off the screen: until source_rect is set it shows the whole sheet,
    # and the screen may be drawn before that (while a map loads).
    s = SpriteInstance.new(@canvas, @chars, x: -1024, y: -1024, z: 0)
    s.source_rect = [0, look_row * PERSON_H, PERSON_W, PERSON_H]
    s
  end

  # Move a person's sprite to map pixel (x, y) (the top-left of its square)
  # showing the given cell of its look. The lower on the map, the nearer:
  # a head that pokes above its square goes behind the feet of the one
  # below. tie (0..7) orders those on the same row (the party's leader first).
  def place(sprite, x, y, frame, tie = 0)
    r = sprite.source_rect
    sprite.source_rect = [frame * PERSON_W, r[1], PERSON_W, PERSON_H] if r[0] != frame * PERSON_W
    z = y * 8 + tie
    sprite.z = z if sprite.z != z
    sprite.move(x - @view_x, y - (PERSON_H - TILE) - @view_y)
  end

  private

  def sheet(tileset)
    @sheets[tileset] ||= TileSheet.new(@canvas, @sc.tiles_path(tileset), cols: 16,
                                       source: @sc.tiles_path(tileset), transparent_color: KEY)
  end
end

# rd_engine: RdRing, the map's squares on the ring canvas.
#
# What the view shows is stamped at once; the margin of a square around it
# is stamped a few squares a frame (BUDGET), after the frame's present, so a
# column or row is there before it comes into sight. The firmware's TileRing stamped a
# whole column (16 squares) or row (28) in the frame it came into sight, and
# looked over every square of the view whenever the view crossed a square:
# on an ESP32-P4 that frame took 20-30 ms more than the others and presented
# that much late, a stumble on every square of a walk (fmruby-core
# doc/scroll_lab/report/r2.md).
#
# The ring must be the margin's size (RdView::RING_W x RING_H) so that no two
# squares of the view and its margin share a slot.
class RdRing
  BUDGET = 5                     # margin squares stamped a frame
  KEY_W = 4096                   # a square's key: (y + KEY_W) * KEY_W * 2 + x + KEY_W

  def initialize(map, sheet, w, h)
    @map = map
    @sheet = sheet
    @gfx = sheet.gfx
    @w = w
    @h = h
    @layers = map.layer_count
    @stamped = Array.new(w * h, -1)  # slot => key of the square stamped there (-1: none)
    @queue = []                      # [x, y] of squares in the margin not yet stamped
    @x0 = nil                        # the margin's rect last time, in squares (inclusive)
    @y0 = @x1 = @y1 = 0
  end

  # Stamp square (x, y) again (a door or chest opened), if it is in the ring.
  def invalidate(x, y)
    i = slot(x, y)
    if @stamped[i] == key(x, y)
      @stamped[i] = -1
      @queue.unshift([x, y])
    end
    nil
  end

  # The view is the pixel rect (vx, vy, vw, vh) of the map: stamp what of it
  # is missing (the margin's squares wait for ahead). True when it drew
  # something (the canvas is to be presented).
  def ensure_view(vx, vy, vw, vh)
    ts = RdView::TILE
    tx0 = vx / ts
    ty0 = vy / ts
    tx1 = (vx + vw - 1) / ts
    ty1 = (vy + vh - 1) / ts
    return jump(tx0, ty0, tx1, ty1) unless grow(tx0 - 1, ty0 - 1, tx1 + 1, ty1 + 1)
    q = @queue
    drew = false
    i = 0
    while i < q.size
      e = q[i]
      x = e[0]
      y = e[1]
      if x >= tx0 && x <= tx1 && y >= ty0 && y <= ty1
        drew = true if stamp(x, y)
        q.delete_at(i)
      else
        i += 1
      end
    end
    drew
  end

  # Stamp up to BUDGET squares of the margin (after the frame is presented:
  # they are out of sight). True when it drew something.
  def ahead
    q = @queue
    drew = false
    n = BUDGET
    while n > 0 && !q.empty?
      e = q.shift
      x = e[0]
      y = e[1]
      next if x < @x0 || x > @x1 || y < @y0 || y > @y1   # left the margin: queued again if it comes back
      drew = true if stamp(x, y)
      n -= 1
    end
    drew
  end

  private

  def key(x, y) = (y + KEY_W) * KEY_W * 2 + x + KEY_W
  def slot(x, y) = (y % @h) * @w + x % @w

  # The view went somewhere new (a new map, a warp): stamp all of it now and
  # queue the margin around it.
  def jump(tx0, ty0, tx1, ty1)
    @queue = []
    drew = false
    y = ty0
    while y <= ty1
      x = tx0
      while x <= tx1
        drew = true if stamp(x, y)
        x += 1
      end
      y += 1
    end
    enqueue(@x0, @y0, @x1, ty0 - 1)
    enqueue(@x0, ty1 + 1, @x1, @y1)
    enqueue(@x0, ty0, tx0 - 1, ty1)
    enqueue(tx1 + 1, ty0, @x1, ty1)
    drew
  end

  # The margin is now the rect (x0, y0)-(x1, y1): queue the squares that
  # came into it (a strip after a step). False after a jump (no overlap with
  # the last one): nothing queued, see jump.
  def grow(x0, y0, x1, y1)
    return true if x0 == @x0 && y0 == @y0 && x1 == @x1 && y1 == @y1
    ox0 = @x0
    oy0 = @y0
    ox1 = @x1
    oy1 = @y1
    @x0 = x0
    @y0 = y0
    @x1 = x1
    @y1 = y1
    return false if ox0.nil? || x0 > ox1 || x1 < ox0 || y0 > oy1 || y1 < oy0
    # the columns left and right of the old rect, all rows
    enqueue(x0, y0, ox0 - 1, y1) if x0 < ox0
    enqueue(ox1 + 1, y0, x1, y1) if x1 > ox1
    # the rows above and below it, in the columns the old one had
    cx0 = x0 > ox0 ? x0 : ox0
    cx1 = x1 < ox1 ? x1 : ox1
    enqueue(cx0, y0, cx1, oy0 - 1) if y0 < oy0
    enqueue(cx0, oy1 + 1, cx1, y1) if y1 > oy1
    true
  end

  def enqueue(x0, y0, x1, y1)
    y = y0
    while y <= y1
      x = x0
      while x <= x1
        @queue << [x, y]
        x += 1
      end
      y += 1
    end
  end

  # Stamp square (x, y) in its slot unless it is there already.
  def stamp(x, y)
    i = slot(x, y)
    k = key(x, y)
    return false if @stamped[i] == k
    ts = RdView::TILE
    dx = (x % @w) * ts
    dy = (y % @h) * ts
    @gfx.fill_rect(dx, dy, ts, ts, 0)
    li = 0
    while li < @layers
      @sheet.stamp(@map.tile_at(x, y, layer: li), dst_x: dx, dst_y: dy)
      li += 1
    end
    @stamped[i] = k
    true
  end
end
