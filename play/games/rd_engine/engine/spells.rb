# rd_engine: RdSpells, the table of spells and monsters' skills
# (scenario/spells.json).
#
# An entry: name, kind and what the kind needs --
#   hurt    range: [least, most] damage (armor does not soften it)
#   heal    range: HP given back
#   sleep   chance: percent that each one it is cast on falls asleep
#   cure    takes the poison away
#   poison  (a monster's bite) a blow, then chance: percent it poisons
#   exit    out of a dungeon, to where its events file says (`outside`)
#   home    back to where the party last stayed (RdGame#home)
# all: true -- on every foe (hurt, sleep) or every member (heal).
# A member's spell has who (a member id), level (learnt there) and mp; a
# monster's skill has neither and costs nothing. field: true -- it can be
# cast while walking (the menu); battle: false -- it cannot in a battle.
# line: what is said when it is used, after the user's name (a spell's is
# "は<name>を唱えた！").
class RdSpells
  def initialize(path)
    @list = RdJson.parse(File.read(path))["spells"]
    @table = {}
    i = 0
    while i < @list.size
      @table[@list[i]["name"]] = @list[i]
      i += 1
    end
  end

  def [](name) = @table[name] || raise("rd_engine: no spell #{name}")
  def known?(name) = @table.key?(name)

  # The spells member_id knows at level, in the table's order.
  def known(member_id, level)
    list = []
    i = 0
    while i < @list.size
      s = @list[i]
      list << s if s["who"] == member_id && s["level"] <= level
      i += 1
    end
    list
  end

  # The spells member_id learns on reaching level.
  def learnt_at(member_id, level)
    @list.select { |s| s["who"] == member_id && s["level"] == level }
  end

  def self.field?(s) = s["field"] == true
  def self.battle?(s) = s["battle"] != false

  # Damage or healing, somewhere in its range.
  def self.roll(s)
    r = s["range"]
    r[0] + rand(r[1] - r[0] + 1)
  end

  # On one it is aimed at (not all of a side, nor nobody).
  def self.aimed?(s) = !s["all"] && s["kind"] != "exit" && s["kind"] != "home"
end
