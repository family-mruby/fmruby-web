# rd_engine: RdMap, one made map (scenario/maps/<name>.rdb).
#
# The file is an RdBin (tools/make_maps.rb writes it; the chunks are listed
# there). The tiles go to the board's TileMap, which draws them; what each
# square is (blocked, border, door, chest, counter) and the exits are read straight
# from the file's String.
#
# Two kinds of coordinates:
#   squares   the bordered map the engine moves in (0, 0 is the border's corner)
#   map's own the map as its source writes it; the scenario and the exits use these
# to_square turns one into the other.
class RdMap
  BLOCK = 1
  BORDER = 2
  DOOR = 4
  LOCK = 8
  CHEST = 16
  COUNTER = 32                   # a shop counter: talk across it
  NO_MAP = 255
  NO_TILE = 255
  OVER = 1                       # the TileMap layer doors and chests are on

  attr_reader :index, :tiles, :tileset, :width, :height, :pad_x, :pad_y

  def initialize(index, path)
    @index = index
    @bin = RdBin.read(path)
    at = @bin.offset("INFO")
    @pad_x = @bin.u16(at)
    @pad_y = @bin.u16(at + 2)
    @tileset = @bin.u8(at + 8)
    @edge = at + 9
    @tiles = TileMap.from_bytes(@bin.slice("FMAP"))
    @width = @tiles.width       # squares, border included
    @height = @tiles.height
    @cell = @bin.offset("CELL")
    @exits = @bin.offset("EXIT")
    @exit_count = @bin.length("EXIT") / 10
    @open = @bin.offset("OPEN")
    @places = @bin.has?("PLAC") ? @bin.offset("PLAC") : 0
    @places_end = @bin.has?("PLAC") ? @places + @bin.length("PLAC") : 0
    @own_w = @bin.u16(at + 4)
    @own_h = @bin.u16(at + 6)
    @regions = @bin.has?("REGN") ? @bin.offset("REGN") : nil
  end

  def to_square(x, y) = [x + @pad_x, y + @pad_y]

  def blocked?(x, y) = (cell(x, y) & BLOCK) != 0
  def border?(x, y) = (cell(x, y) & BORDER) != 0
  def door?(x, y) = (cell(x, y) & DOOR) != 0
  def locked?(x, y) = (cell(x, y) & LOCK) != 0
  def chest?(x, y) = (cell(x, y) & CHEST) != 0
  def counter?(x, y) = (cell(x, y) & COUNTER) != 0

  # Open the door or chest on square (x, y): its tile becomes the opened one
  # and it is a door or chest no more (a door can be walked through; a chest
  # still blocks). The caller redraws the square.
  def open(x, y)
    c = cell(x, y)
    return if (c & (DOOR | CHEST)) == 0
    t = @tiles.tile_at(x, y, layer: OVER)
    if t
      to = @bin.u8(@open + t)
      @tiles.set_tile(x, y, to == NO_TILE ? nil : to, layer: OVER)
    end
    door = (c & DOOR) != 0
    c &= ~(DOOR | LOCK | CHEST)
    c &= ~BLOCK if door
    @bin.set_u8(@cell + y * @width + x, c)
  end

  # The exit on square (x, y): [map index, x, y, direction] with x, y in the
  # target map's own coordinates and direction 255 to keep facing; or nil.
  def exit_at(x, y)
    mx = x - @pad_x
    my = y - @pad_y
    i = 0
    while i < @exit_count
      at = @exits + i * 10
      if @bin.u16(at) == mx && @bin.u16(at + 2) == my
        return [@bin.u8(at + 4), @bin.u16(at + 5), @bin.u16(at + 7), @bin.u8(at + 9)]
      end
      i += 1
    end
    nil
  end

  # Where walking off the map leads, like exit_at, or nil.
  def edge
    to = @bin.u8(@edge)
    return nil if to == NO_MAP
    [to, @bin.u16(@edge + 1), @bin.u16(@edge + 3), @bin.u8(@edge + 5)]
  end

  # The named place (a String) of this map: [x, y, direction] in the map's
  # own coordinates (direction 255: keep facing), or nil. Read from the
  # file's String; nothing is kept per place.
  def place(name)
    d = @bin.data
    at = @places
    while at < @places_end
      n = d.getbyte(at)
      if n == name.bytesize && d.byteslice(at + 1, n) == name
        at += 1 + n
        return [@bin.u16(at), @bin.u16(at + 2), @bin.u8(at + 4)]
      end
      at += 1 + n + 5
    end
    nil
  end

  # The region painted on the map's own (x, y): 1 to 9, or 0 when none
  # (or the map has no regions). Read from the file's String. 1.3.0.
  def region(x, y)
    return 0 if @regions.nil? || x < 0 || y < 0 || x >= @own_w || y >= @own_h
    @bin.u8(@regions + y * @own_w + x)
  end

  private

  # Outside the bordered map counts as border (and blocked).
  def cell(x, y)
    return BLOCK | BORDER if x < 0 || y < 0 || x >= @width || y >= @height
    @bin.u8(@cell + y * @width + x)
  end
end
