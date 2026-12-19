# Milde castle: the king's hall (the opening and the ending), the store
# room behind the locked door, the sage, the merchant and the healer.
# The language is in engine/event.rb.
music :town

# The opening: Yuu stands before the king when the game starts.
# The ending: back in the castle after the dragon is sealed.
arrive do
  if !flags[:quest]
    say "揺れが続くミルデの国。\nユウはハルト王に呼ばれた。"
    say "王「よく来てくれた、ユウ。\nこの揺れは北の山の竜、\nガンクリュウが目を覚ましたからだ。」"
    say "王「昔、竜は封印の石で\n眠らされた。その石は南西の\n洞穴の奥にある。」"
    say "王「石を探し出し、竜の巣で\n再び封じてくれ。」"
    say "王「コナの町のミナが\n封印の言葉を知っているはずだ。」"
    gold 100
    say "ユウは100ゴールドを受け取った。"
    say "王「兵士のガロを連れてゆけ。\n頼んだぞ。」"
    join :garo
    set :quest
  elsif flags[:dragon_sealed] && !flags[:ending]
    set :ending
    say "城の皆がユウたちを迎えた。"
    say "王「揺れが収まった。\nよくぞ竜を封じてくれた！」"
    say "王「ミルデの国はそなたたちを\n忘れぬ。本当にありがとう。」"
    say "こうしてミルデの国に\n静かな日々が戻った。"
    ending
  end
end

person :king, look: "Warrior-Red", at: [12, 4], dir: :down do
  if flags[:dragon_sealed]
    say "王「そなたたちはミルデの誇りだ。」"
  elsif bag.has?("封印の石")
    say "王「封印の石を見つけたか！\n竜の巣は北の山の洞穴だ。\n気をつけてゆけ。」"
    unless bag.has?("峠の通行手形")
      say "王「峠の関所には通行手形が要る。\n手形を預けた東の物見の塔から\n知らせが途絶えておるのだ……。」"
    end
  else
    say "王「封印の石は南西の洞穴の\n奥だ。頼んだぞ。」"
  end
end

person :garo, look: "Soldier-Red", at: [14, 5], dir: :left do
  say "ガロ「王様、お任せを。」"
end

person :minister, look: "Character-Base", at: [10, 5], dir: :right do
  if flags[:dragon_sealed]
    say "大臣「揺れが収まって、\nやっと眠れるわい。」"
  else
    say "大臣「旅の支度は町でするとよい。\nコナの町は城の南西じゃ。」"
  end
end

person :sage, look: "Mage-Red", at: [20, 4], dir: :down do
  i = choose "老人「何を聞きたい？」", "竜", "封印", "別に"
  case i
  when 0 then say "老人「ガンクリュウは火を吐く。\n体力を高めてから行け。」"
  when 1 then say "老人「石を持って竜を倒せば、\n封印の言葉が届くはずじゃ。」"
  else say "老人「そうか。」"
  end
end

person :merchant, look: "Soldier-Yellow", at: [5, 13], dir: :down do
  say "商人「城の鍛冶の品々だよ。」"
  shop "鉄の槍", "魔法の杖", "鋼の剣", "大きな弓", "鎖帷子", "魔法のローブ", "鉄の盾", "鉄兜"
end

person :healer, look: "Archer-Purple", at: [21, 14], dir: :down do
  if ask "シスター「お疲れでしょう。\n休んでいきますか？」"
    recover
    say "皆の傷が癒えた。"
  else
    say "シスター「どうぞご無事で。」"
  end
end

person :gate_guard, look: "Soldier-Blue", at: [9, 19], dir: :right do
  if flags[:dragon_sealed]
    say "兵士「英雄のお帰りだ！」"
  else
    say "兵士「城を出て南西へゆけば\nコナの町だ。」"
  end
end

person :soldier, look: "Soldier-Blue", at: [6, 9], walk: 3 do
  say "兵士「東の部屋のシスターは\nただで傷を治してくれるぞ。」"
end

chest at: [2, 3], item: "鉄の盾"
chest at: [5, 3], gold: 300
