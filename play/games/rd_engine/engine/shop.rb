# rd_engine: RdShop, the town's services -- a shop (buy, sell), the
# inn and the church -- for the scenario words shop, inn and church
# (RdScript). Each runs in the event fiber like any event: questions in the
# message window, lists in RdPanes.
class RdShop
  LEFT = 8
  TOP = 8
  LIST_W = 220
  GOLD_X = LEFT + LIST_W + 4
  GOLD_W = 100
  REVIVE = 20                    # the church asks this many gold a level

  def initialize(io, game, items, world)
    @io = io
    @panes = io.panes
    @game = game
    @items = items
    @world = world
  end

  # ---- a shop ----

  # goods: the item names it sells.
  def shop(goods)
    open_gold
    c = @io.choose("いらっしゃい！　何のご用ですか？", ["買う", "売る", "やめる"], 2)
    while c < 2
      c == 0 ? buy(goods) : sell
      @io.hush
      c = @io.choose("他にもご用は？", ["買う", "売る", "やめる"], 2)
    end
    @io.say("またどうぞ！")
    @panes.remove(@gold)
  end

  # ---- the inn ----

  # price: gold a person for the night.
  def inn(price)
    cost = price * @game.party.size
    open_gold
    if @io.choose("旅人の宿にようこそ。\n一晩#{cost}ゴールドです。泊まりますか？", ["はい", "いいえ"], 1) != 0
      @io.say("またどうぞ。")
      return
    end
    if @game.gold < cost
      @io.say("お金が足りないようですね。")
      return
    end
    pay(cost)
    @io.say("ごゆっくりお休みください。")
    @io.hush
    @panes.remove(@gold)
    dark = @panes.dark          # the night passes, as long as its tune
    @world.sound.jingle(:inn)
    @io.sleep(RdSound::LENGTH[:inn])
    @panes.remove(dark)
    @world.resume_music
    i = 0
    while i < @game.party.size
      m = @game.party[i]
      m.restore if m.alive?
      i += 1
    end
    @game.home = @world.where
    @io.say("おはようございます。\n行ってらっしゃいませ！")
  end

  # ---- the church ----

  def church
    open_gold
    while @io.choose("ここは教会です。\nどんなご用ですか？", ["生き返らせる", "やめる"], 1) == 0
      revive
      @io.hush
    end
    @io.say("あなたがたに神のご加護を。")
  end

  private

  def gold_line = ["G", @game.gold]

  # The gold box beside the lists; the panes close with the event.
  def open_gold
    @gold = @panes.text(GOLD_X, TOP, GOLD_W, [gold_line])
  end

  def pay(cost)
    @game.gold -= cost
    @gold.lines = [gold_line]
  end

  def buy(goods)
    labels = []
    i = 0
    while i < goods.size
      labels << [goods[i], @items.price(goods[i])]
      i += 1
    end
    list = @panes.list(LEFT, TOP, LIST_W, labels)
    while true
      @io.show("どれにしますか？")
      i = @io.pick(list)
      break if i < 0
      buy_one(goods[i])
      @io.hush
      @gold.lines = [gold_line]
    end
    @panes.remove(list)
  end

  def buy_one(item)
    price = @items.price(item)
    if @game.gold < price
      @io.say("お金が足りないようです。")
    elsif @game.count(item) >= RdGame::MAX
      @io.say("それはもう持ちきれませんよ。")
    elsif @io.choose("#{item}ですね。#{price}ゴールドです。\n買いますか？", ["はい", "いいえ"], 1) == 0
      pay(price)
      @game.give(item)
      wear_now(item) if @items.slot(item)
      @io.say("毎度ありがとうございます！")
    end
  end

  # Put it on someone who can wear it now? What they wore goes in the bag.
  def wear_now(item)
    who = []
    labels = []
    i = 0
    while i < @game.party.size
      m = @game.party[i]
      if @items.wears?(item, m.id)
        who << m
        labels << m.name
      end
      i += 1
    end
    return if who.empty?
    labels << "しない"
    c = @io.choose("今、装備しますか？", labels, labels.size - 1)
    return if c >= who.size
    @game.take(item)
    old = who[c].wear(item)
    @game.give(old) if old
  end

  def sell
    if @game.bag.empty?
      @io.say("売れる物を持っていないようですね。")
      return
    end
    while true
      labels = []
      ok = []
      i = 0
      while i < @game.bag.size
        name = @game.bag[i][0]
        sellable = !@items.key?(name) && @items.sell_price(name) > 0
        labels << [name, sellable ? @items.sell_price(name) : "-"]
        ok << sellable
        i += 1
      end
      list = @panes.list(LEFT, TOP, LIST_W, labels, ok)
      @io.show("どれを売りますか？")
      i = @io.pick(list)
      @panes.remove(list)
      return if i < 0
      item = @game.bag[i][0]
      price = @items.sell_price(item)
      if @io.choose("#{item}なら#{price}ゴールドで\n買い取りましょう。よろしいですか？", ["はい", "いいえ"], 1) == 0
        @game.take(item)
        @game.gold += price
        @gold.lines = [gold_line]
      end
      @io.hush
      return if @game.bag.empty?
    end
  end

  def revive
    dead = []
    labels = []
    i = 0
    while i < @game.party.size
      m = @game.party[i]
      unless m.alive?
        dead << m
        labels << [m.name, m.level * REVIVE]
      end
      i += 1
    end
    if dead.empty?
      @io.say("皆さん元気なようですね。")
      return
    end
    list = @panes.list(LEFT, TOP, LIST_W, labels)
    @io.show("誰を生き返らせますか？")
    i = @io.pick(list)
    @panes.remove(list)
    return if i < 0
    m = dead[i]
    cost = m.level * REVIVE
    @io.hush
    if @io.choose("#{m.name}を生き返らせるには\n#{cost}ゴールド要ります。よろしいですか？", ["はい", "いいえ"], 1) != 0
      return
    end
    if @game.gold < cost
      @io.say("お金が足りないようです。")
      return
    end
    pay(cost)
    m.restore
    @io.say("神よ！　#{m.name}に命を！\n#{m.name}は生き返った！")
  end
end
