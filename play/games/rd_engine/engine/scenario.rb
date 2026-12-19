# rd_engine: RdScenario, the scenario directory's tables and paths.
#
# scenario/game.json names the title (and the line under it, the map that
# drifts under it, the opening's pages and the credits' lines), the tile
# sets, the maps (in the order the made map files number them), the looks
# (rows of gfx/chars.png), where the game starts, who is in the party and
# the item that opens locked doors, and the voice text ticks in ("voice":
# a name of RdSound::VOICES, or "none" / left out for none).
# scenario/events/<map>.rb holds a map's people and events (engine/event.rb).
# Replacing scenario/ makes another story.
#
# members.json: the party's members and the experience each level needs.
# items.json: the things one can carry, buy and wear (RdItems).
# spells.json: the members' spells and the monsters' skills (RdSpells);
# a monster's "skills" are [[name, percent of its turns], ...].
# monsters.json: the monsters; each one's picture is a cell of
# gfx/monsters.png, or of gfx/big.png if it is "big" (tools/bake_gfx.rb lays
# them out in this order), and "cell" is added here saying which.
class RdScenario
  attr_reader :title, :subtitle, :title_map, :opening, :credits, :start, :home, :key_item, :items, :spells,
              :dir, :voice

  # dir: the scenario's directory, ending in "/".
  def initialize(dir)
    @dir = dir
    g = RdJson.parse(File.read(dir + "game.json"))
    @title = g["title"]
    @subtitle = g["subtitle"]
    @title_map = g["title_map"]
    @opening = g["opening"]
    @credits = g["credits"]
    @tilesets = g["tilesets"]
    @maps = g["maps"]
    @looks = g["looks"]
    @start = g["start"]
    @home = g["home"]
    @party = g["party"]
    @key_item = g["key_item"]
    @voice = g["voice"]
    @items = RdItems.new(dir + "items.json")
    @spells = RdSpells.new(dir + "spells.json")
    @monsters = RdJson.parse(File.read(dir + "monsters.json"))["monsters"]
    small = 0
    big = 0
    i = 0
    while i < @monsters.size
      m = @monsters[i]
      if m["big"]
        m["cell"] = big
        big += 1
      else
        m["cell"] = small
        small += 1
      end
      i += 1
    end
  end

  # The party at the start: RdMembers, in walking order.
  def members = @party.map { |id| member(id) }

  # A new RdMember of this id, at level 1 (members.json is read each time:
  # the table is wanted only when someone joins).
  def member(id) = find_member(id) || raise("no member #{id}")

  # The same, or nil when members.json has no such id (a save from before
  # the member was renamed).
  def find_member(id)
    t = RdJson.parse(File.read(@dir + "members.json"))
    e = t["members"].find { |m| m["id"] == id }
    e ? RdMember.new(e, t["levels"], @items, @spells) : nil
  end

  def monster(id) = @monsters.find { |m| m["id"] == id } || raise("no monster #{id}")

  def map_index(name) = @maps.index(name) || raise("no map #{name}")
  def map_name(index) = @maps[index]
  def map_path(index) = @dir + "maps/" + @maps[index] + ".rdb"
  def tiles_path(tileset) = @dir + "gfx/tiles_" + @tilesets[tileset] + ".png"
  def tileset_count = @tilesets.size
  def look_row(name) = @looks.index(name) || raise("no look #{name}")
  def gfx(name) = @dir + "gfx/" + name

  # scenario/events/common.rb (the events' shared methods), or nil.
  def common
    path = @dir + "events/common.rb"
    File.exist?(path) ? File.read(path) : nil
  end

  # Map index's events, read from its file (an RdMapDsl), or nil if it has
  # none. Compiled each time the map is entered: the code goes with the map
  # at the next GC, so only the map in use is held.
  def events(index)
    path = @dir + "events/" + @maps[index] + ".rb"
    return nil unless File.exist?(path)
    dsl = RdMapDsl.new
    dsl.instance_eval(&eval("proc do\n" + File.read(path) + "\nend"))
    dsl
  end
end
