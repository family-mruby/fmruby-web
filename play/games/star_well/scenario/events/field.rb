# The field between the village and the old well (the well square is the
# way down).
music :field

encounter every: 16, foes: [:jelly, :bat], most: 2

chest at: [19, 12], item: "薬草"

search at: [4, 11] do
  say "立て札「北 ホタル村\n東 古井戸」"
end
