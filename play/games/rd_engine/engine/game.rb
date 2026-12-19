# rd_engine: RdGame, what the story has come to -- the party, flags,
# the bag, the gold, the doors and chests opened on each map, and where the
# party wakes after a wipe-out; the events' numbers (vars), their own
# records and which of them have run, and the journey's numbers (stats).
#
# The bag is the party's, one for all: [[item name, count], ...] in the
# order things came in, at most MAX of a kind. What a member wears is not
# in it (RdMember#equip). save / load give and take plain data for the save
# file (RdSave).
class RdGame
  MAX = 99

  attr_reader :bag, :party
  attr_accessor :gold, :home

  # party: the RdMembers, in walking order; home: {"map", "x", "y", "dir"}.
  def initialize(party, home)
    reset(party, home)
  end

  # A new game, in this same object (the event runner and the shops hold it).
  def reset(party, home)
    @party = party
    @home = home
    @flags = {}
    @bag = []
    @gold = 0
    @opened = {}        # map index => squares opened (y * width + x)
    @vars = {}          # name => whole number (events' vars[:name])
    @own = {}           # event key => {name => value} (an event's me.self)
    @seen = {}          # event key => true once it has run (me.first_time?)
    @stats = {}         # "steps", "battles", "wins", "escapes", "saves" => count
    @play_ms = 0
  end

  attr_reader :play_ms

  # Anyone still standing.
  def alive?
    i = 0
    while i < @party.size
      return true if @party[i].alive?
      i += 1
    end
    false
  end

  def flag?(name) = @flags[name] == true

  def set_flag(name, on)
    if on
      @flags[name] = true
    else
      @flags.delete(name)
    end
  end

  # ---- the events' records ----

  def var(name) = @vars[name] || 0

  def set_var(name, n)
    @vars[name] = n
  end

  # An event's own record (key: RdWorld's name for the event), or nil.
  def own(key, name)
    h = @own[key]
    h ? h[name] : nil
  end

  def set_own(key, name, v)
    h = (@own[key] ||= {})
    if v.nil? || v == false
      h.delete(name)
      @own.delete(key) if h.empty?
    else
      h[name] = v
    end
  end

  # Note that the event of key runs: true if it had never run before.
  def first_run(key)
    return false if @seen[key]
    @seen[key] = true
    true
  end

  # ---- the journey's numbers ----

  def stat(name) = @stats[name] || 0

  def count_up(name)
    @stats[name] = stat(name) + 1
  end

  def play(ms)
    @play_ms += ms
  end

  # ---- the bag ----

  # Put one in: false if the bag holds MAX of it already.
  def give(item)
    e = entry(item)
    if e
      return false if e[1] >= MAX
      e[1] += 1
    else
      @bag << [item, 1]
    end
    true
  end

  def has?(item) = !entry(item).nil?

  def count(item)
    e = entry(item)
    e ? e[1] : 0
  end

  # Take one out: false if there was none.
  def take(item)
    i = 0
    while i < @bag.size
      e = @bag[i]
      if e[0] == item
        e[1] -= 1
        @bag.delete_at(i) if e[1] == 0
        return true
      end
      i += 1
    end
    false
  end

  # The squares opened on map index (a list the caller adds to).
  def opened(index) = (@opened[index] ||= [])

  # ---- the save ----

  # where: {"map", "x", "y", "dir"} -- the party's place.
  def save(where)
    members = []
    i = 0
    while i < @party.size
      members << @party[i].save
      i += 1
    end
    opened = {}
    @opened.each { |k, v| opened[k.to_s] = v }
    stats = {}
    @stats.each { |k, v| stats[k] = v }
    stats["play_time"] = @play_ms / 1000
    {"version" => 3, "where" => where, "home" => @home, "gold" => @gold,
     "flags" => @flags.keys, "bag" => @bag, "opened" => opened, "members" => members,
     "vars" => @vars, "self" => @own, "seen" => @seen.keys, "stats" => stats}
  end

  # Who walks in the party, by id.
  def member?(id) = @party.any? { |m| m.id == id }

  # A member joins at the end of the line, as strong as the weakest already
  # in it (its level, not its experience points' worth of luck).
  def join(m)
    low = @party.map { |p| p.level }.min || 1
    while m.level < low
      m.exp = m.next_exp
      m.level_up
    end
    m.hp = m.max_hp
    m.mp = m.max_mp
    @party << m
  end

  # d: what save gave; items: the RdItems. make: a block that makes the
  # RdMember of an id, or nil for an id the scenario no longer has (the
  # party is the save's, in its order).
  #
  # A save may be older than a renaming: things the items table does not
  # know are left out of the bag (and RdMember#load takes them off), and a
  # member it does not know stays out of the party. If no one is left, the
  # party is the one a new game starts with (first: a proc making it).
  # What came in later (version 3: vars, self, seen, stats) is empty in an
  # older save.
  def load(d, items, first, &make)
    @home = d["home"]
    @gold = d["gold"]
    @flags = {}
    d["flags"].each { |f| @flags[f] = true }
    @bag = []
    d["bag"].each { |e| @bag << e if items.known?(e[0]) }
    @opened = {}
    d["opened"].each { |k, v| @opened[k.to_i] = v }
    @vars = d["vars"] || {}
    @own = d["self"] || {}
    @seen = {}
    (d["seen"] || []).each { |k| @seen[k] = true }
    @stats = {}
    (d["stats"] || {}).each { |k, v| @stats[k] = v unless k == "play_time" }
    @play_ms = (d["stats"] || {})["play_time"].to_i * 1000
    list = d["members"]
    @party = []
    i = 0
    while i < list.size
      m = make.call(list[i]["id"])
      if m
        m.load(list[i])
        @party << m
      end
      i += 1
    end
    @party = first.call if @party.empty?
  end

  private

  def entry(item)
    i = 0
    while i < @bag.size
      return @bag[i] if @bag[i][0] == item
      i += 1
    end
    nil
  end
end
