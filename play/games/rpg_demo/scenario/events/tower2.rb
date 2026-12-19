# The eastern watchtower, the top: Gaz, the dragon's lizard captain, keeps
# the pass's warrant here. Beating him gets it back.
music :dungeon
outside :field, :tower_gate
encounter every: 14, foes: [:ember, :lizard, :venom, :golem]

step at: [10, 5] do
  unless flags[:gaz_beaten]
    say "トカゲの戦士が立ちはだかった！"
    say "ガズ「ガンクリュウ様の目覚めを\n邪魔する者は、このガズが\n許さん！」"
    if battle(:gaz, boss: true)
      set :gaz_beaten
      say "ガズ「ぐっ……ガンクリュウ様が\nお前たちなど……」\nガズは逃げていった。"
      give "峠の通行手形"
      say "ユウは峠の通行手形を取り返した！"
    end
  end
end

search at: [10, 3] do
  say "竜の印が床に\n刻まれている。"
end

chest at: [14, 2], gold: 300
