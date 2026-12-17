# W2b の指示書: 世代別 GC でノードのフィールドが化ける件の根本原因

> 計画: plan.md。経緯: report/w2.md の「見込みと違ったこと」

## 目的

W2 で、600 個以上のソースを続けて `Prism.parse` して木を dump すると、決まった位置でノードのフィールドが別のオブジェクト
(String や nil) に化けた。`GC.generational_mode = false` で起きなくなるので、test/gems/prism_tree.rb は世代別を切って
回避している。**回避のままにせず、根本原因を突き止めて直す**。ブラウザでエディタを長く使えば同じことが起きうるうえ、
原因が mruby の VM なら Family mruby のファームウェア (同じ mruby) にも関わるため。

## 分かっていること (W2)

- MRB_GC_STRESS のビルドでは木は CRuby と一致する。parse 直後に全ノードを確かめても壊れていない
- parse 直後に木を Ruby で丸ごと写し、元の木を手放してから dump しても化ける
- gray stack を大きくしても起きる
- 純 Ruby の再現は作れていない
- W1 の「単独なら通る」1 件 (opening・credits の幅の警告が mruby で 4 件) が同じ根かもしれない

## やること

1. 再現を固定する (回避を外した prism_tree.rb を、決まった材料・決まった順で)
2. 原因を突き止める。疑う順の目安 (読んで変えてよい):
   - 自分の gem の C (lib/gems/picoruby-prism-ast) の GC の守り: arena の保存と復元、C の局所変数に持った値が確保の間に
     回収されうる所、**write barrier の抜け** (古いオブジェクトに C から新しい値を入れる所。`mrb_iv_set` 以外の書き込み、
     RData・配列への直接の書き込み、`mrb_ary_push` の前に作った配列が old になる経路)
   - picoruby-cruby-compat の C (Process.clock_gettime ほか)、picoruby-zlib の C も同じ目で
   - mruby の VM の側 (世代別 GC の write barrier の抜け、ivar の table の伸ばし、`mrb_obj_iv_set` の経路)
   - 「Ruby で写した木でも化ける」は、写しが化けたのか、写す前に化けていたのかを分けて確かめる
   - MRB_GC_STRESS で起きないのは、全部の GC が full になるからかもしれない。世代別のまま毎回 minor を回す、など、
     世代別の性質を残した stress を作ると早く見える
3. 直す。原因が自分の gem ならそこを直す。上流 (mruby・PicoRuby) なら lib/upstream/ の差分で直し、純 C か純 Ruby の
   最小の再現を report に書く (上流には出さないが、記録として)
4. 回避 (`GC.generational_mode = false`) を外して `rake test` が通る
5. W1 の幅の警告の 1 件が同じ根だったかを確かめる (known_failures.txt から外せるなら外す)
6. 原因が mruby の VM なら、fmruby-core の木の mruby が同じ版・同じ所を持つかを**読んで**報告に書く (fmruby-core は触らない)

## 受け入れ条件

- 根本原因が説明でき、直した。回避を外して `rake test` が通る (数と時間を出す)
- 材料の数を増やす (例: 同じ材料を 3 周) か、世代別の stress で、直す前は化け・直した後は化けないことを示す

## 触ってよい範囲

- fmruby-web の全部。コミットしてよい。fmruby-core・<family-mruby-apps の checkout>・<family-mruby-apps の作業木 (dev/rpg-editor)> は触らない。push しない

## 止まる条件

- 原因が mruby の VM で、直すと VM の動き (GC の性質・速さ) が変わる規模になるとき (直し方の候補を書いて返す)
- 3 時間を超えるとき (分かったところまでを返す)

## 決まり

- 報告は日本語の常体で、doc/report/w2b.md に置き (書けなければ本文で返す)、plan.md には確定した結果だけ
- コミットのトレーラ: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` と
  `Claude-Session: https://claude.ai/code/session_01Ay4JVQtvCrK2E7qBG9KRWK`
- コードのコメントは英語・ASCII。個人の値をコミットに入れない
- 起こしたプロセスは自分の PID だけで止める (`pgrep -x 名前 -a`。`pgrep -f`・`ps | grep` は使わない)
- 一時の置き場は <一時の置き場>/w2b/
