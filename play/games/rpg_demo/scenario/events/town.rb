# The town of Kona: Mina joins here. The shopkeepers stand behind their
# stalls, before their shops.
music :town

person :mina, look: "Mage-Cyan", at: [18, 14], dir: :down do
  say "ミナ「あなたたち、お城の人？\n竜を封じに行くのね。」"
  say "ミナ「封印の言葉は私の家に\n伝わっているの。\n私も一緒に行く！」"
  join :mina
end

person :fisher, look: "Soldier-Blue", at: [12, 10], dir: :down do
  if flags[:dragon_sealed]
    say "男「揺れが止んだら、池に\n魚が戻ってきたよ。」"
  else
    say "男「揺れのせいで、池の魚が\nみんな逃げちまった。」"
  end
end

person :girl, look: "Archer-Purple", at: [3, 16], walk: 2 do
  if party.include?(:rita)
    say "娘「リタ、無事だったのね！」"
  else
    say "娘「弓の上手なリタが\n南西の洞穴へ行ったきり\n戻らないの。」"
  end
end

person :boy, look: "Soldier-Yellow", at: [16, 16], walk: 2 do
  if flags[:dragon_sealed]
    say "少年「竜を封じたって本当？\nすごいや！」"
  else
    say "少年「北の山から時々\n唸り声が聞こえるんだ。」"
  end
end

person :old, look: "Warrior-Red", at: [9, 15], dir: :right do
  say "老人「南西の洞穴は町の\n南をずっと行った先じゃ。\n毒消し草を忘れずにな。」"
end

person :smith, look: "Warrior-Red", at: [3, 6], dir: :down do
  say "武器屋「武器と防具の店だよ。」"
  shop "棍棒", "銅の剣", "短い弓", "樫の杖", "皮の鎧", "旅人のローブ", "皮の盾", "皮の帽子"
end

person :grocer, look: "Mage-Red", at: [7, 6], dir: :down do
  shop "薬草", "上薬草", "毒消し草"
end

person :innkeeper, look: "Soldier-Blue", at: [12, 7], dir: :down do
  inn 3
end

person :priest, look: "Character-Base", at: [20, 6], dir: :down do
  church
end
