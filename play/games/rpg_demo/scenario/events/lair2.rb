# The dragon's lair, the deep floor: the dragon waits in its hall.
music :dungeon
outside :field, :lair_gate
encounter every: 14, foes: [:lizard, :venom, :bison, :knight, :wyrm]

step at: [13, 9] do
  unless flags[:dragon_sealed]
    say "ゴゴゴゴ……\n竜が目を開いた！"
    say "ガンクリュウ「小さき者どもよ、\nまたわしを眠らせに来たか！」"
    if battle(:dragon, boss: true)
      say "ミナ「今よ！　封印の言葉を！」"
      say "封印の石がまばゆく光った！\nガンクリュウは石の中へ\n吸い込まれていった……。"
      take "封印の石"
      set :dragon_sealed
      say "山の揺れがぴたりと止んだ。\nさあ、王様に知らせに帰ろう。"
      warp :field, :lair_gate
    end
  end
end

search at: [17, 6] do
  if flags[:dragon_sealed]
    say "古い封印の魔法陣だ。\nもう何も起こらない。"
  else
    say "古い封印の魔法陣が\n怪しく光っている。"
  end
end
