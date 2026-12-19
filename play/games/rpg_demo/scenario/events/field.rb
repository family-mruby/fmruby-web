# The field, in three lands. Each gatehouse's guard stands in its gateway
# until he lets the party by (then he is gone, for good: gone:). The dragon's
# lair opens at the northern peaks' foot, but lets the party in only with
# the seal stone.
music :field

# The monsters: the north beyond the range, the south-west over the river,
# the south-east round the highland, and the middle (everything else).
encounter every: 18, foes: [:bee, :snake, :spider, :lizard], area: [0, 0, 47, 12]
encounter every: 18, foes: [:fox, :snail, :bee, :snake], area: [0, 14, 12, 39]
encounter every: 18, foes: [:snake, :spider, :candle, :bloodbat], area: [28, 21, 47, 39]
encounter every: 20, foes: [:jelly, :bat, :fox, :snail]

# The western gatehouse, over the bridge at the valley's mouth: the cave of
# the seal lies beyond.
person :west_guard, look: "Soldier-Blue", at: [6, 26], dir: :up, gone: :west_gate do
  if party.include?(:mina)
    say "兵士「おお、コナのミナ殿も\n一緒か。封印の家の\n方なら間違いない。」"
    say "兵士「通るがよい。\n洞穴は谷を抜けた先だ。」"
    set :west_gate
    leave :west_guard
  else
    say "兵士「この先は魔物の谷。\n封印の洞穴に行くなら\nコナの町で支度を整えよ。」"
  end
end

# The northern gatehouse, in the pass: only the bearer of the seal stone,
# with the pass's warrant (taken to the eastern watchtower by the dragon's men).
person :north_guard, look: "Soldier-Red", at: [23, 13], dir: :down, gone: :north_gate do
  if bag.has?("封印の石") && !bag.has?("峠の通行手形")
    say "兵士「それは封印の石……！\nだが峠の通行手形がなければ\n門は開けられぬ決まりだ。」"
    say "兵士「手形は東の物見の塔に\n預けてあったが、竜の手下に\n乗っ取られてしまったのだ。」"
    say "兵士「塔は東の高台の上だ。\n高台へは東側の石段から\n登れる。」"
  elsif bag.has?("封印の石")
    say "兵士「封印の石と峠の通行手形……！\n王のお言葉どおりだ。」"
    say "兵士「竜の巣は山の向こう、\n川を渡って西だ。\nどうか無事で。」"
    set :north_gate
    leave :north_guard
  else
    say "兵士「北の山の関所だ。\n竜が目覚めて危ない。\n封印の石を持つ者しか通せぬ。」"
    say "兵士「それに峠の通行手形も\n要るのだ。」"
  end
end

step at: [8, 3] do
  if flags[:dragon_sealed]
    say "洞穴は静まり返っている。"
  elsif bag.has?("封印の石")
    say "封印の石がかすかに光った……"
    warp :lair1, :stairs_up
  else
    say "奥から恐ろしい唸り声が\n響いてくる。\n封印の石がなければ……。"
  end
end

# What the dead ends hold (tools/gen_field.rb puts the chests, signs and
# stones there): a chest or a hidden find, and a word from a sign or a
# stone, which tells of the hidden ones.
chest at: [20, 38], item: "上薬草"
chest at: [3, 37], item: "毒消し草"
chest at: [39, 34], item: "古の剣"

search at: [17, 28] do
  say "立て札にこう書いてある。\n「この先、海。\n何もないぞ。」"
end

search at: [29, 28] do
  say "古い石碑だ。\n「高台の物見は、竜の来るを\n火で知らせるために建てられた」"
end

search at: [2, 11] do
  say "古い石碑だ。\n「この山並みが千年の間\n竜の眠りを守ってきた」"
end

search at: [45, 6] do
  say "苔むした石碑だ。\n「森の南の外れ、海を望む\n草の根元に星を埋める」"
end

search at: [45, 11] do
  if flags[:found_crown]
    say "特に変わったものはない。"
  else
    set :found_crown
    give "星の冠"
    say "草の根元に何か埋まっている。\nユウは星の冠を見つけた！"
  end
end

search at: [3, 3] do
  say "石碑に刻まれている。\n「狩人ここに眠る。\n竜に弓を引いたただ一人の者」"
  say "「その弓は西の端に\n今も眠る」"
end

search at: [1, 3] do
  if flags[:found_bow]
    say "特に変わったものはない。"
  else
    set :found_bow
    give "銀の弓"
    say "土の中に細長い包みがある。\nユウは銀の弓を見つけた！"
  end
end

search at: [45, 37] do
  say "朽ちかけた立て札だ。\n「灯台守の小屋跡。\n蓄えは足元に」"
end

search at: [43, 38] do
  if flags[:found_jar]
    say "特に変わったものはない。"
  else
    set :found_jar
    gold 200
    say "土の中に古い壺がある。\n200ゴールドを手に入れた！"
  end
end
