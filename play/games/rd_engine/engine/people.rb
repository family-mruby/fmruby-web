# rd_engine: RdPeople, the people of the map the party is on.
#
# Each stands on a square, or wanders near home: now and then it tries a
# step in a random direction, within `walk` squares of home, onto a square
# nobody stands on or is walking to. A step slides like the party's.
# Talked to, a person turns to face the party.
class RdPeople
  STEP_MS = 300
  REST_MS = 1200                 # at least this long between a wanderer's steps
  REST_MORE_MS = 2400            # and up to this much more
  RETRY_MS = 400                 # after a step it could not take: 400..800 ms
  TILE = 16

  attr_reader :size

  # list: [[look row, x, y, dir, walk, block, id, voice], ...] in squares.
  def initialize(view, map, list)
    @view = view
    @map = map
    @size = list.size
    @xs = Array.new(@size, 0)
    @ys = Array.new(@size, 0)
    @fx = Array.new(@size, 0)
    @fy = Array.new(@size, 0)
    @hx = Array.new(@size, 0)    # home
    @hy = Array.new(@size, 0)
    @dirs = Array.new(@size, 0)
    @reach = Array.new(@size, 0)
    @t0 = Array.new(@size, nil)  # when the step under way began
    @next = Array.new(@size, 0)  # when a wanderer next tries a step
    @blocks = []
    @ids = []
    @voices = []
    @sprites = []
    now = Machine.board_millis
    i = 0
    while i < @size
      p = list[i]
      @xs[i] = @fx[i] = @hx[i] = p[1]
      @ys[i] = @fy[i] = @hy[i] = p[2]
      @dirs[i] = p[3]
      @reach[i] = p[4]
      @next[i] = now + rest
      @blocks << p[5]
      @ids << p[6]
      @voices << p[7]
      @sprites << view.person(p[0])
      i += 1
    end
  end

  # The person standing on, or stepping onto or off, square (x, y), or nil.
  def at(x, y)
    i = 0
    while i < @size
      return i if (@xs[i] == x && @ys[i] == y) || (@t0[i] && @fx[i] == x && @fy[i] == y)
      i += 1
    end
    nil
  end

  def block(i) = @blocks[i]
  def voice(i) = @voices[i]
  def id(i) = @ids[i]
  def x(i) = @xs[i]
  def y(i) = @ys[i]
  def dir(i) = @dirs[i]

  # The person of this id (still on the map), or nil.
  def find(id)
    i = @ids.index(id)
    i && @sprites[i] ? i : nil
  end

  # Turn person i to d and step that way if it can (an event moves it):
  # true when it stepped. The step slides over STEP_MS.
  def step(i, d, now, walk)
    @dirs[i] = d
    nx = @xs[i] + RdWalk::DX[d]
    ny = @ys[i] + RdWalk::DY[d]
    return false if @map.blocked?(nx, ny) || walk.on?(nx, ny) || at(nx, ny)
    @fx[i] = @xs[i]
    @fy[i] = @ys[i]
    @xs[i] = nx
    @ys[i] = ny
    @hx[i] = nx                  # it stays near where it was taken
    @hy[i] = ny
    @t0[i] = now
    true
  end

  def face(i, dir)
    @dirs[i] = dir
  end

  # The person of this id walks off the map (joined the party): gone until
  # the map is entered again.
  def leave(id)
    i = @ids.index(id)
    return unless i && @sprites[i]
    @sprites[i].destroy
    @sprites[i] = nil
    @xs[i] = @ys[i] = @fx[i] = @fy[i] = -1
    @reach[i] = 0
    @t0[i] = nil
  end

  # Finish slides, and start wanderers' steps unless still (an event runs).
  # walk: the party (they keep off its squares). True when anyone moved.
  def update(now, walk, still)
    moved = false
    i = 0
    while i < @size
      if @t0[i]
        moved = true
        @t0[i] = nil if now - @t0[i] >= STEP_MS
      elsif !still && @reach[i] > 0 && now >= @next[i]
        moved = true     # it turns, at least
        # Hemmed in that way: look another way soon, rather than stand in a doorway.
        @next[i] = try_step(i, now, walk) ? now + rest : now + RETRY_MS + rand(RETRY_MS)
      end
      i += 1
    end
    moved
  end

  def draw(now, frame_step)
    i = 0
    while i < @size
      if @sprites[i]
        @view.place(@sprites[i], slide(@fx[i], @xs[i], i, now), slide(@fy[i], @ys[i], i, now),
                    @dirs[i] * 2 + frame_step)
      end
      i += 1
    end
  end

  def destroy
    i = 0
    while i < @size
      @sprites[i]&.destroy
      i += 1
    end
    @sprites = []
  end

  private

  def rest = REST_MS + rand(REST_MORE_MS)

  # Turn a random way and step there if it can. True when it stepped.
  def try_step(i, now, walk)
    d = rand(4)
    @dirs[i] = d
    nx = @xs[i] + RdWalk::DX[d]
    ny = @ys[i] + RdWalk::DY[d]
    return false if (nx - @hx[i]).abs > @reach[i] || (ny - @hy[i]).abs > @reach[i]
    return false if @map.blocked?(nx, ny) || walk.on?(nx, ny) || at(nx, ny)
    @fx[i] = @xs[i]
    @fy[i] = @ys[i]
    @xs[i] = nx
    @ys[i] = ny
    @t0[i] = now
    true
  end

  def slide(from, to, i, now)
    t0 = @t0[i]
    return to * TILE if t0.nil? || from == to
    f = now - t0
    f = STEP_MS if f > STEP_MS
    (from * TILE * (STEP_MS - f) + to * TILE * f) / STEP_MS
  end
end
