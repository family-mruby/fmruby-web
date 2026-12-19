# The old well, the deep floor: the one who took the star shard waits at
# the mouth of the inner room.
music :dungeon
outside :field, :well
encounter every: 14, foes: [:yurabi, :iwagai, :horafuku]

step at: [10, 8] do
  unless flags[:beaten]
    shake
    say "ゴゴゴ……\n闇の中から、大きな影が\n現れた！"
    say "アカリクイ「この光は\nもうわしのものだ……！」"
    if party.include?(:seri) && party[:seri].alive?
      say "セリ「トキ、いくよ！」"
    end
    if battle(:akarikui, boss: true)
      set :beaten
      flash
      say "アカリクイは闇にとけて\n消えていった。"
      give "星のかけら"
      se :chest
      say "トキは星のかけらを\n手に入れた！"
      say "さあ、村へ帰ろう。"
      fade_out
      warp :village, :plaza, arrive: true
      fade_in
    end
  end
end

chest at: [18, 12], item: "上薬草"

search at: [16, 11] do
  rest_here "岩のすき間から、\n星のような光がこぼれている。\n力がわいてきた。"
end
