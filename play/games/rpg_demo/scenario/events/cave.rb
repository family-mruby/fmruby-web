# The cave of the seal: Rita is beset in the first hall; the seal stone lies
# at the end of the eastern passage, and its stone guardian wakes on the
# way in.
music :dungeon
outside :field, :cave_gate
encounter every: 16, foes: [:candle, :spider, :spikes, :bloodbat, :golem]

person :rita, look: "Archer-Green", at: [11, 4], dir: :left do
  say "リタ「危ない！　魔物が来る！」"
  if battle(:spider, :spider)
    say "リタ「助かった……。私はリタ。\n封印の石を探しに来たの？」"
    say "リタ「私も連れていって。\n傷の手当てなら任せて！」"
    join :rita
  end
end

step at: [28, 7] do
  unless flags[:guardian_beaten]
    say "石の壁が動き出した！\n「石を求める者よ、\n力を示せ……」"
    if battle(:guardian, boss: true)
      set :guardian_beaten
      say "石の番人は崩れ落ちた。"
    end
  end
end

chest at: [4, 9], item: "銅の鍵"
chest at: [28, 10], item: "封印の石"
