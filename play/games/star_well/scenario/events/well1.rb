# The old well, the first floor: the key to the locked door lies in the
# south-west room; the stairs down are behind the door.
music :dungeon
outside :field, :well
encounter every: 12, foes: [:bat, :yurabi, :hikariga], most: 2

arrive do
  if me.first_time?
    say "ひんやりとした風が\n奥から吹いてくる。"
    if party.include?(:seri)
      say "セリ「足もとに\n気をつけてね。」"
    end
  end
end

chest at: [8, 14], item: "井戸の鍵"
chest at: [24, 3], gold: 60

search at: [19, 6] do
  rest_here "石がほのかに光っている。\n手をかざすと、体が\n温かくなった。"
end
