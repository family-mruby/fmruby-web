# rd_engine: what an event reads the game through -- small views
# over RdGame and RdWorld, so a scenario never touches the engine's own
# objects (event.rb lists the words).
#
# Each view is made once per RdScript and kept; a member's view is a
# small wrapper made when asked for. Plain values (flags, vars, an event's
# own records) can be written through them; anything with an after-effect
# (items, gold, members, HP) is a verb of RdScript instead.

# A member of the party, read only.
class RdMemberView
  def initialize(m)
    @m = m
  end

  def id = @m.id.to_sym
  def name = @m.name
  def level = @m.level
  def hp = @m.hp
  def max_hp = @m.max_hp
  def mp = @m.mp
  def max_mp = @m.max_mp
  def exp = @m.exp
  def next_exp = @m.next_exp
  def power = @m.power
  def armor = @m.armor
  def speed = @m.speed
  def alive? = @m.alive?
  def asleep? = @m.asleep?
  def poisoned? = @m.poisoned?

  # The names of what it wears (no empty places).
  def equip
    out = []
    e = @m.equip
    i = 0
    while i < e.size
      out << e[i] if e[i]
      i += 1
    end
    out
  end

  def equipped?(item)
    e = @m.equip
    i = 0
    while i < e.size
      return true if e[i] == item
      i += 1
    end
    false
  end

  def knows?(spell)
    list = @m.spells
    i = 0
    while i < list.size
      return true if list[i]["name"] == spell
      i += 1
    end
    false
  end
end

# The party, in walking order: party.size, party.leader, party[:id] (nil
# when not in it), party.include?(:id), party.ids, and each / map / any? /
# all? / count over the members' views.
class RdPartyView
  def initialize(game)
    @game = game
  end

  def size = @game.party.size
  def leader = RdMemberView.new(@game.party[0])
  def include?(id) = @game.member?(id.to_s)

  def [](id)
    list = @game.party
    s = id.to_s
    i = 0
    while i < list.size
      return RdMemberView.new(list[i]) if list[i].id == s
      i += 1
    end
    nil
  end

  def ids
    list = @game.party
    out = []
    i = 0
    while i < list.size
      out << list[i].id.to_sym
      i += 1
    end
    out
  end

  def each
    list = @game.party
    i = 0
    while i < list.size
      yield RdMemberView.new(list[i])
      i += 1
    end
    self
  end

  def map
    out = []
    each { |m| out << yield(m) }
    out
  end

  def any?
    each { |m| return true if yield(m) }
    false
  end

  def all?
    each { |m| return false unless yield(m) }
    true
  end

  def count
    return size unless block_given?
    n = 0
    each { |m| n += 1 if yield(m) }
    n
  end
end

# The bag: bag["薬草"] is how many (0 when none), bag.has?("薬草"),
# bag.items (the names, in the bag's order), bag.size (kinds of thing).
class RdBagView
  def initialize(game)
    @game = game
  end

  def [](item) = @game.count(item)
  def has?(item) = @game.has?(item)
  def size = @game.bag.size

  def items
    b = @game.bag
    out = []
    i = 0
    while i < b.size
      out << b[i][0]
      i += 1
    end
    out
  end
end

# flags[:f] (true or false) and flags[:f] = true / false.
class RdFlagsView
  def initialize(game)
    @game = game
  end

  def [](name) = @game.flag?(name.to_s)

  def []=(name, on)
    @game.set_flag(name.to_s, on ? true : false)
  end
end

# vars[:v] (0 until written) and vars[:v] = n: whole numbers only.
class RdVarsView
  def initialize(game)
    @game = game
  end

  def [](name) = @game.var(name.to_s)

  def []=(name, n)
    raise ArgumentError, "rd_engine: vars[:#{name}] takes a whole number, not #{n.inspect}" unless n.is_a?(Integer)
    @game.set_var(name.to_s, n)
  end
end

# An event's own records (me.self): me.self[:a] (nil until written) and
# me.self[:a] = value (true, false or a number; false or nil forgets it).
class RdSelfView
  def initialize(game)
    @game = game
    @key = nil
  end

  attr_writer :key

  def [](name) = @game.own(@key, name.to_s)

  def []=(name, v)
    @game.set_own(@key, name.to_s, v)
  end
end

# The event running now (me): who or what it belongs to.
#   id      a person's id; a search, step or arrive has one made from the
#           map and the place (:town_search_16_5, :town_arrive)
#   x, y    where it is, in the map's own coordinates
#   first_time?  true while the event runs for the first time ever
#   self[:a]     its own records (RdSelfView)
class RdMeView
  def initialize(game)
    @own = RdSelfView.new(game)
    @owner = nil
    @first = false
  end

  # owner: [id, key, x, y] (RdWorld#owner) or nil; first: true on its first run.
  def set(owner, first)
    @owner = owner
    @first = first
    @own.key = owner ? owner[1] : ""
  end

  def id = @owner && @owner[0]
  def x = @owner && @owner[2]
  def y = @owner && @owner[3]
  def first_time? = @first

  # Not an endless def: "def self =" reads ambiguously to some parsers.
  def self
    @own
  end
end

# The party on the map: player.map (the map's name, a Symbol), x, y,
# facing (:down, :up, :left or :right), in?(:map), region (the region
# painted on the leader's square, 0 when none; 1.3.0).
class RdPlayerView
  def initialize(world)
    @world = world
  end

  def map = @world.where["map"].to_sym
  def x = @world.where["x"]
  def y = @world.where["y"]
  def facing = @world.where["dir"].to_sym
  def in?(name) = @world.where["map"] == name.to_s
  def region = @world.region_here
end

# The journey's numbers: steps, battles, wins, escapes, play_time
# (seconds), saves.
class RdStatsView
  def initialize(game)
    @game = game
  end

  def steps = @game.stat("steps")
  def battles = @game.stat("battles")
  def wins = @game.stat("wins")
  def escapes = @game.stat("escapes")
  def saves = @game.stat("saves")
  def play_time = @game.play_ms / 1000
end
