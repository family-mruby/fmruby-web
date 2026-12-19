# Hotaru village: the shrine of the star light in the middle, the elder in
# front of his house to the north, the shop and the inn at their counters.
# The road south leads out to the field (the map's edge).
music :town

arrive do
  if me.first_time?
    balloon :player, :surprise
    say "トキ「……祠の灯りが、\n消えてる！」"
    say "トキ「長老さまに\n聞いてみよう。」"
  elsif bag.has?("星のかけら")
    balloon :player, :music
    say "トキ「村に帰ってきた！\n星のかけらを\n祠に戻そう。」"
  end
end

person :elder, look: "Soldier-Blue", at: [7, 5], dir: :down, voice: :low do
  if flags[:lamp_lit]
    say "長老「おお、トキ。\n星灯りが戻って、村は\nすっかり明るくなった。」"
    if party.include?(:seri)
      say "長老「セリも、よく\nついて行ってくれた。」"
    end
    say "長老「これからは、おまえが\nホタル村の灯り守りじゃ。」"
    ending
  elsif bag.has?("星のかけら")
    say "長老「それは星のかけら！\n祠に戻しておくれ。」"
  elsif flags[:asked]
    say "長老「古井戸は村を出て\n東じゃ。鍵のかかった扉は\n井戸の鍵で開くはずじゃ。」"
  else
    say "長老「トキ、灯りが消えたのを\n見たな。」"
    say "長老「祠の『星のかけら』が\n持ち去られたのじゃ。\n古井戸から来た魔物にな。」"
    say "長老「灯り守りの孫のおまえに\n頼みたい。かけらを\n取り戻してくれんか。」"
    set :asked
    gold 80
    say "トキは 80 ゴールドを\n受け取った。"
    leave :guard
  end
end

person :seri, look: "Mage-Red", at: [15, 8], dir: :down, voice: :soft do
  if flags[:asked]
    say "セリ「おじいちゃんから聞いたよ。\n井戸へ行くんでしょ？」"
    if ask "セリ「わたしも連れていって！\n薬草のことなら任せて。」"
      join :seri
    else
      say "セリ「……気が変わったら\n声をかけてね。」"
    end
  else
    say "セリ「祠の灯りが消えてから、\n夜がとても暗いの。」"
    say "セリ「長老さまが、北の家で\nみんなの話を聞いているよ。」"
  end
end

person :guard, look: "Soldier-Blue", at: [12, 15], dir: :up, gone: :asked do
  say "見張り「夜は危ない。\n長老さまのお許しが\nなければ通せないよ。」"
end

person :grocer, look: "Soldier-Blue", at: [5, 7], dir: :down do
  say "道具屋「いらっしゃい。\n井戸へ行くなら、薬草を\n忘れずにね。」"
  shop "薬草", "上薬草", "銅の剣", "木の杖", "皮の鎧", "旅人の服"
end

person :innkeeper, look: "Archer-Purple", at: [20, 7], dir: :down do
  inn 4
end

person :kid, look: "Archer-Purple", at: [9, 12], walk: 2 do
  vars[:kid_talks] += 1
  if vars[:kid_talks] >= 3 && !me.self[:gift]
    say "子ども「また来たの？\nしょうがないなあ。\nこれ、あげる！」"
    give "薬草"
    say "トキは薬草をもらった。"
    me.self[:gift] = true
  elsif flags[:lamp_lit]
    say "子ども「夜でも外で\n遊べるようになったよ！」"
  else
    say "子ども「暗いのこわい……。\nはやく灯りがつくといいな。」"
  end
end

person :dancer, look: "Mage-Red", at: [14, 8], walk: 1, appear: :lamp_lit do
  balloon me, :music
  say "娘「星灯りの下で踊るのが\nこの村のならわしなの。」"
end

search at: [12, 4] do
  if flags[:lamp_lit]
    say "星灯りが、やさしく\n村を照らしている。"
  elsif bag.has?("星のかけら")
    say "トキは星のかけらを\n祠にそっと戻した。"
    take "星のかけら"
    fade_out
    se :spell
    wait 500
    fade_in
    flash
    set :lamp_lit
    say "祠に、星灯りがともった！"
    if party.include?(:seri)
      say "セリ「きれい……。\nトキ、ありがとう！」"
    end
    say "長老さまに知らせよう。"
  else
    say "からっぽの祠。\n星のかけらが置かれていた\nくぼみがある。"
  end
end
