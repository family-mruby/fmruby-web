# rd_engine: RdPanes, the stacked windows of the menu and the shops
# -- lists to pick from and boxes of text, white frames on black, over
# the map and the message window.
#
# They have a see-through canvas of their own, made when the first pane
# opens and let go when the last closes (close). Later panes lie on top.
# A list is picked from through RdEventRunner#pick, which moves its cursor.
#
#   list = panes.list(x, y, w, labels, enabled = nil, rows: 8)
#   text = panes.text(x, y, w, lines)
#   card = panes.card(lines)        the screen black, lines centred (scroll=)
#   panes.title(text, sub, y)       a big title, outlined, over what is below
#   panes.remove(pane)  panes.close
#
# A label or line is a String, or [left, right] with right set flush right.
class RdPanes
  KEY = 0x01
  W = 426
  H = 240
  Z_OFFSET = 4                   # over the map, a battle and the message window
  ROW = 17
  PAD = 7

  def initialize(app)
    @app = app
    @c = nil
    @stack = []
    @active = nil                # the list being picked from
  end

  def open? = !@c.nil?

  def list(x, y, w, labels, enabled = nil, rows: 8)
    push(RdPaneList.new(self, x, y, w, labels, enabled, rows))
  end

  def text(x, y, w, lines)
    push(RdPaneText.new(self, x, y, w, lines))
  end

  # The whole screen black (a night at the inn).
  def dark = push(RdPaneDark.new)

  def card(lines) = push(RdPaneCard.new(self, lines))
  def title(text, sub, y) = push(RdPaneTitle.new(text, sub, y))

  def remove(pane)
    @stack.delete(pane)
    @active = nil if @active.equal?(pane)
    draw
  end

  def active=(pane)
    @active = pane
    draw
  end

  def close
    return unless @c
    @app.delete_canvas_gfx(@c)
    @c = nil
    @stack = []
    @active = nil
  end

  # ---- for the panes ----

  def draw
    return unless @c
    @c.fill_rect(0, 0, W, H, KEY)
    i = 0
    while i < @stack.size
      @stack[i].draw(@c, @stack[i].equal?(@active))
      i += 1
    end
    @c.present(0, 0)
  end

  def text_width(s) = @c.text_width(s, :ja, 12)

  private

  def push(pane)
    unless @c
      @c = @app.create_canvas_gfx(width: W, height: H, z_offset: Z_OFFSET, transparent: true,
                                  transparent_color: KEY)
      @c.set_font(:ja, 12)
    end
    @stack << pane
    draw
    pane
  end
end

# What the two kinds share: a frame and lines in it.
class RdPane
  attr_reader :x, :y, :w

  def bottom = @y + height

  # The left part, and the right part flush right, of a line.
  def put(c, panes, x, y, w, line, color)
    if line.is_a?(Array)
      c.draw_text(x, y, line[0], color)
      r = line[1].to_s
      c.draw_text(x + w - panes.text_width(r), y, r, color)
    else
      c.draw_text(x, y, line, color)
    end
  end

  def frame(c, h)
    c.fill_round_rect(@x, @y, @w, h, 5, FmrbGfx::WHITE)
    c.fill_round_rect(@x + 2, @y + 2, @w - 4, h - 4, 4, FmrbGfx::BLACK)
  end
end

class RdPaneList < RdPane
  attr_reader :index

  def initialize(panes, x, y, w, labels, enabled, rows)
    @panes = panes
    @x = x
    @y = y
    @w = w
    @labels = labels
    @enabled = enabled
    @rows = rows
    @index = 0
    @top = 0
  end

  def size = @labels.size
  def enabled?(i) = @enabled.nil? || @enabled[i]

  def set_label(i, label)
    @labels[i] = label
    @panes.draw
  end
  def height = (size < @rows ? size : @rows) * RdPanes::ROW + RdPanes::PAD * 2

  def move(d)
    return if size == 0
    @index = (@index + d) % size
    @top = @index if @index < @top
    @top = @index - @rows + 1 if @index >= @top + @rows
    @panes.draw
  end

  def draw(c, active)
    frame(c, height)
    n = size < @rows ? size : @rows
    i = 0
    while i < n
      k = @top + i
      ty = @y + RdPanes::PAD + i * RdPanes::ROW
      c.draw_text(@x + 8, ty, "▶", active ? FmrbGfx::WHITE : FmrbGfx::GRAY) if k == @index
      put(c, @panes, @x + 22, ty, @w - 32, @labels[k], enabled?(k) ? FmrbGfx::WHITE : FmrbGfx::GRAY)
      i += 1
    end
    c.draw_text(@x + @w - 14, @y + 1, "▲", FmrbGfx::WHITE) if @top > 0
    c.draw_text(@x + @w - 14, bottom - 13, "▼", FmrbGfx::WHITE) if @top + n < size
  end
end

class RdPaneText < RdPane
  LINE = 14

  def initialize(panes, x, y, w, lines)
    @panes = panes
    @x = x
    @y = y
    @w = w
    @lines = lines
  end

  def height = @lines.size * LINE + RdPanes::PAD * 2

  def lines=(lines)
    @lines = lines
    @panes.draw
  end

  def draw(c, _active)
    frame(c, height)
    i = 0
    while i < @lines.size
      put(c, @panes, @x + 10, @y + RdPanes::PAD + i * LINE, @w - 20, @lines[i], FmrbGfx::WHITE)
      i += 1
    end
  end
end

class RdPaneDark
  def draw(c, _active)
    c.fill_rect(0, 0, RdPanes::W, RdPanes::H, FmrbGfx::BLACK)
  end
end

# The screen black, with lines centred on it from the top (scroll moves
# them up by that many pixels: the credits).
class RdPaneCard
  LINE = 18

  attr_reader :lines

  def initialize(panes, lines)
    @panes = panes
    @lines = lines
    @scroll = 0
  end

  # The pixels the lines take, from the first to the last.
  def height = @lines.size * LINE

  # Where the first line is when not scrolled: centred, or at the top if
  # they do not fit.
  def top
    t = (RdPanes::H - height) / 2
    t < 0 ? 0 : t
  end

  def lines=(lines)
    @lines = lines
    @panes.draw
  end

  def scroll=(y)
    @scroll = y
    @panes.draw
  end

  def draw(c, _active)
    c.fill_rect(0, 0, RdPanes::W, RdPanes::H, FmrbGfx::BLACK)
    y0 = top - @scroll
    i = 0
    while i < @lines.size
      y = y0 + i * LINE
      if y > -LINE && y < RdPanes::H
        t = @lines[i]
        c.draw_text((RdPanes::W - @panes.text_width(t)) / 2, y, t, FmrbGfx::WHITE)
      end
      i += 1
    end
  end
end

# A title in big letters (the 16 px face at twice its size), outlined in
# black so it reads over the map, and a line under it.
class RdPaneTitle
  SIZE = 2
  # RGB332 colours of the letters, from the outside in
  SHADOW = 0x20                  # dark red-black, the drop shadow
  RIM = 0x80                     # dark red, the inner rim
  LIGHT = 0xFE                   # pale yellow, the top edge of each stroke
  DEEP = 0xE8                    # orange, the bottom edge
  GOLD = 0xFC                    # yellow-orange, the face
  # The outer black rim: 3 px round the letters, diagonals too.
  RING = [-3, -3, 0, -3, 3, -3, -3, 0, 3, 0, -3, 3, 0, 3, 3, 3]

  def initialize(text, sub, y)
    @text = text
    @sub = sub
    @y = y
  end

  def draw(c, _active)
    c.set_font(:ja, 16)
    c.set_text_size(SIZE)
    x = (RdPanes::W - c.text_width(@text)) / 2
    y = @y
    c.draw_text(x + 4, y + 5, @text, SHADOW)
    i = 0
    while i < RING.size
      c.draw_text(x + RING[i], y + RING[i + 1], @text, FmrbGfx::BLACK)
      i += 2
    end
    c.draw_text(x - 1, y, @text, RIM)
    c.draw_text(x + 1, y, @text, RIM)
    c.draw_text(x, y - 2, @text, RIM)
    c.draw_text(x, y + 2, @text, RIM)
    c.draw_text(x, y + 1, @text, DEEP)
    c.draw_text(x, y - 1, @text, LIGHT)
    c.draw_text(x, y, @text, GOLD)
    c.set_font(:ja, 12)
    c.set_text_size(1)
    return if @sub.nil? || @sub.empty?   # no line under the title: no black band either
    w = c.text_width(@sub)
    sx = (RdPanes::W - w) / 2
    c.fill_rect(sx - 4, @y + 38, w + 8, 16, FmrbGfx::BLACK)
    c.draw_text(sx, @y + 40, @sub, FmrbGfx::WHITE)
  end
end
