# rd_engine: RdItems, the table of things (scenario/items.json).
#
# An item is known by its name: the scenario writes `give "薬草"`.
# Its entry: kind (tool, key, weapon, armor, shield, helmet), price (what a
# shop asks; it buys back at half; none for a key), and by kind:
#   tool    heal: HP it gives back, or cure: "poison" (takes it away)
#   weapon  power: added to the strength of a blow
#   armor, shield, helmet  armor: added to the defence
# who: the member ids that can wear it.
class RdItems
  SLOTS = ["weapon", "armor", "shield", "helmet"]   # a member's four places, in this order
  SLOT_NAMES = ["武器", "鎧", "盾", "兜"]

  def initialize(path)
    list = RdJson.parse(File.read(path))["items"]
    @table = {}
    i = 0
    while i < list.size
      @table[list[i]["name"]] = list[i]
      i += 1
    end
  end

  def [](name) = @table[name] || raise("rd_engine: no item #{name}")
  def known?(name) = @table.key?(name)

  # Which of a member's places it goes in (0..3), or nil if it is not worn.
  def slot(name) = SLOTS.index(self[name]["kind"])

  def wears?(name, member_id)
    who = self[name]["who"]
    !who.nil? && who.include?(member_id)
  end

  def tool?(name) = self[name]["kind"] == "tool"
  def key?(name) = self[name]["kind"] == "key"
  def price(name) = self[name]["price"] || 0
  def sell_price(name) = price(name) / 2

  # What it adds: the blow for a weapon, the defence for the rest.
  def bonus(name)
    e = self[name]
    e["power"] || e["armor"] || 0
  end
end
