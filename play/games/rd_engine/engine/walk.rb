# rd_engine: RdWalk, the party walking on a map in a line.
#
# The leader steps a square at a time; each follower steps onto the square
# the one ahead of it just left, so the party winds along the leader's path.
# A step slides over STEP_MS; positions in between are worked out from the
# time given. RdWorld gives a clock that moves FRAME_MS a frame (not the real
# time): every frame then moves the same 2 px, which scrolls evenly even when
# a frame takes longer to draw (the real time made steps of 2, 3 or 4 px).
# On entering a map the party stands on one square and spreads out as it walks.
# No drawing here: RdView draws what px / py / dirs say.
class RdWalk
  STEP_MS = 272                  # 8 frames of RdWorld::FRAME_MS: 2 px each
  CARRY_MS = 34                  # one frame of RdWorld::FRAME_MS (see step)
  START_MS = 34                  # a step from standing is a frame in on its first frame (see step)
  TILE = 16
  DOWN = 0
  UP = 1
  LEFT = 2
  RIGHT = 3
  KEEP = 255
  DIR_NAMES = { "down" => DOWN, "up" => UP, "left" => LEFT, "right" => RIGHT }
  DX = [0, 0, -1, 1]
  DY = [1, -1, 0, 0]

  attr_reader :map, :size, :xs, :ys, :dirs

  def initialize(size)
    @size = size
    @xs = Array.new(size, 0)    # squares, where each is going (or stands)
    @ys = Array.new(size, 0)
    @fx = Array.new(size, 0)    # where each comes from
    @fy = Array.new(size, 0)
    @dirs = Array.new(size, DOWN)
    @moving = false
    @t0 = 0
    @t_end = nil
  end

  # Stand the whole party on square (x, y) of map, facing dir (KEEP: as before).
  def enter(map, x, y, dir)
    @map = map
    dir = @dirs[0] if dir == KEEP
    i = 0
    while i < @size
      @xs[i] = @fx[i] = x
      @ys[i] = @fy[i] = y
      @dirs[i] = dir
      i += 1
    end
    @moving = false
    @t_end = nil
  end

  def moving? = @moving

  # One more at the end of the line, on the last one's square.
  def grow
    i = @size - 1
    @xs << @xs[i]
    @ys << @ys[i]
    @fx << @fx[i]
    @fy << @fy[i]
    @dirs << @dirs[i]
    @size += 1
  end

  # The square in front of the leader, facing dir (default: as it faces).
  def ahead_x(dir = @dirs[0]) = @xs[0] + DX[dir]
  def ahead_y(dir = @dirs[0]) = @ys[0] + DY[dir]

  # Turn the leader without stepping.
  def face(dir)
    @dirs[0] = dir
  end

  # Is a member on square (x, y), or stepping off it?
  def on?(x, y)
    i = 0
    while i < @size
      return true if @xs[i] == x && @ys[i] == y
      return true if @moving && @fx[i] == x && @fy[i] == y
      i += 1
    end
    false
  end

  # The leader tries a step in dir at time now (ms). Returns :moved,
  # :blocked, or the map's edge exit [map, x, y, dir] when the step would
  # leave the map (there is no slide then).
  def step(dir, now)
    @dirs[0] = dir
    nx = @xs[0] + DX[dir]
    ny = @ys[0] + DY[dir]
    if @map.border?(nx, ny)
      return @map.edge || :blocked
    end
    return :blocked if @map.blocked?(nx, ny)
    i = 0
    while i < @size
      @fx[i] = @xs[i]
      @fy[i] = @ys[i]
      i += 1
    end
    @xs[0] = nx
    @ys[0] = ny
    i = 1
    while i < @size
      @xs[i] = @fx[i - 1]
      @ys[i] = @fy[i - 1]
      d = facing(@xs[i] - @fx[i], @ys[i] - @fy[i])
      @dirs[i] = d if d
      i += 1
    end
    # A step taken the frame after the last one ended carries on from its end
    # time, so a held key walks without a hitch. Any later (the party stood a
    # frame or more, e.g. someone was in the way) it starts afresh: carried
    # over, it jumped the frames it stood (4-6 px at once). Afresh, it counts
    # as one frame in already: RdWorld advances the clock before it asks for
    # the step and draws after, so starting at now showed the party where it
    # stood (0 px) on the frame the key was pressed, and it moved a frame late.
    @t0 = @t_end && now - @t_end <= CARRY_MS ? @t_end : now - START_MS
    @moving = true
    :moved
  end

  # Advance the clock; true when a step has just ended.
  def update(now)
    return false unless @moving
    return false if now - @t0 < STEP_MS
    @moving = false
    @t_end = @t0 + STEP_MS
    true
  end

  # Member i's map pixel (the top-left of its square) at time now.
  def px(i, now) = slide(@fx[i], @xs[i], now)
  def py(i, now) = slide(@fy[i], @ys[i], now)

  private

  def slide(from, to, now)
    return to * TILE if !@moving || from == to
    f = now - @t0
    f = STEP_MS if f > STEP_MS
    f = 0 if f < 0
    (from * TILE * (STEP_MS - f) + to * TILE * f) / STEP_MS
  end

  def facing(dx, dy)
    return RIGHT if dx > 0
    return LEFT if dx < 0
    return DOWN if dy > 0
    return UP if dy < 0
    nil
  end
end
