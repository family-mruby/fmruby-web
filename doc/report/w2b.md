# W2b の報告: 世代別 GC でノードのフィールドが化けた件

受け入れ条件はすべて満たした。止まる条件には当たっていない (原因は自分の gem で、VM は変えていない)。

## 根本原因

**picoruby-prism-ast の C (src/prism_ast.c) の GC の守りの抜け**。VM の GC の誤りではない。

- 木は下から組み立て、できた子は値の stack (`c->values`、GC から見える Array) に積む。親を作るとき、生成した C は
  `pa_set(c, obj, idx, pa_pop(c))` で子を stack から外して親の instance variable に入れていた。外した子は、親に入るまで
  **C の局所変数からしか届かない** (arena にもいない。arena は前のノードを作り終えたときに戻している)
- その間の `mrb_iv_set` は確保をする。shaped な object は ivar が増えるたびに `shaped_iv_alloc()` で新しい塊を
  `mrb_malloc()` する。そして新しい確保 (`p == NULL`) の `mrb_realloc_simple()` は、前の cycle からの確保のバイト数が
  `GC.malloc_threshold` (既定 16 MiB) を越えると `mrb_incremental_gc()` を呼ぶ。世代別では minor GC が一度に
  mark から sweep まで走るので、どこからも届かない子はそこで解放される
- 戻った `shaped_iv_set()` は解放された子の番地を親の slot に書く。続く write barrier はその空き slot を gray に積むので、
  次の mark で「黒い MRB_TT_FREE」ができる。空き slot が別のオブジェクト (String・Proc・Array・Location など) に使われ直すと、
  親のフィールドがそれに化けて見える

### 証拠

1. 世代の不変条件を確かめる計装 (一時のもの、gc.c に `MRB_GC_VERIFY_GEN` で入れて試したあと戻した): mark の終わりに、
   生き残る全オブジェクトの子を `gc_mark_children()` でたどり、sweep で消える (または消えた) ものを指していたら出す。
   直す前の 3 周で、木が化ける直前にこれだけが出た:
   `GCVERIFY gc#1359 full=0 parent Prism::CallNode color=4 -> dead Prism::ArgumentsNode tt=4(FREE) color=4`
   minor の 1358 回目までは出ず、1359 回目で初めて出る。つまり子が消えたのは、親がまだその子を指していない間
   (= 1358 回目の GC が `mrb_iv_set` の中で走った) で、消えた後に番地が書かれた。指している先がちょうど `pa_pop` で
   入れるフィールド (CallNode の arguments) で、色が黒の FREE なのは write barrier が空き slot を積んだ跡
2. バイト数の引き金を切る (`GC.malloc_threshold = 0`) と、**直す前のままで世代別も入れたまま** 3 周 2043 個が全部一致した。
   逆に `GC.malloc_threshold = 256 * 1024` にすると、直す前は 1 周目の 1.3 秒で `deconstruct_keys for Array` で落ちる
3. W2 で分からなかった点もこれで説明がつく
   - 世代別を切ると起きない: 世代別でない GC は 1 回の呼び出しで 1 歩しか進まず、その歩みがちょうど mark の終わりで、
     かつ子がその窓にいる、が重ならないと解放まで行かない。minor は呼ばれるたびに cycle を丸ごと終える
   - MRB_GC_STRESS で起きない: STRESS は `mrb_obj_alloc_core` で full GC を回すだけで、`mrb_realloc_simple` の側は
     MRB_DEBUG のときだけ。外した子を持っている間にオブジェクトの確保は無い
   - gray stack を大きくしても起きる: あふれとは関係ない
   - 局所変数を足すと出なくなる: 確保のバイト数が変わり、16 MiB を越える瞬間がその窓から外れる
   - Ruby で写した木でも化ける: 写す前の木がもう解放済みの slot を指していた (写したのは化ける前の参照そのもの)。
     空き slot は使われ直すまで前の中身の一部 (class など) を残すので、parse 直後の確かめでは見えなかった

## 直したこと

- `pa_pop()`: stack から外した子を `mrb_gc_protect()` で arena に置く。arena は `pa_tree()` がノードごとに戻すので、
  伸びるのは 1 ノードのフィールドの数まで
- `pa_pop_list()`: 配列を作ってから、子を stack に置いたまま配列に写し、そのあとで stack から外す。これまでも配列の容量を
  先に取っていたので実害は無かったが、同じ形の穴を残さない
- `pa_tree()` の最後の根も `pa_pop()` を通す
- 試験: `test/gems/prism_test.rb` に「低い GC.malloc_threshold (16 KiB) のまま 3 回 parse して、全ノードの子が Node・location が
  Location であること」を足した。直す前の mruby では `a child of a call_node is [Prism::Location]` で落ちる。CRuby では
  malloc_threshold が無いので普通に通る
- `test/gems/prism_tree.rb` の `GC.generational_mode = false` とその説明を外した

## 直す前と後

| 確かめ | 直す前 | 直した後 |
|---|---|---|
| 回避なしの dump、681 個 × 3 周 (世代別) | 2 周目の後半で `deconstruct_keys for Proc` で落ちる (61 秒) | 2043 個すべて CRuby と一致 (100 秒) |
| 同じ、GC.malloc_threshold = 256 KiB (世代別の stress) | 1 周目 1.3 秒で落ちる | 2043 個すべて一致 (131 秒) |
| 計装 (GCVERIFY) つき、3 周 | 上の 1 件が出て落ちる | 0 件、2043 個すべて一致 |
| prism_test.rb の新しい試験 | 落ちる | 通る |

## rake test

**3 分 20 秒** (W2 は 3 分 14 秒)。

- `test:gems`: CRuby・mruby とも 30 件 (足した 1 件を含む)、全部通る。Prism の木の一致は **679 of 679** (回避を外したうえで)。
  dump は CRuby 8.9 秒・mruby 27.7 秒
- `test:editor`: mruby 253 of 262 (W2 と同じ)。落ちる 6 件は known_failures.txt と同じ

## W1 の幅の警告の 1 件

**同じ根ではなかった**。直した後も `an opening line and a credits line too wide are found (4)` は落ちる。エディタの試験を
`GC.generational_mode = false` にして流しても同じく 4 件で落ちるので、GC とは関係しない。known_failures.txt からは外さない
(理由の欄も W0 の見立てのまま)。

## fmruby-core の mruby (読んだだけ)

fmruby-core の components/picoruby-esp32/picoruby の mruby は、こちらと**同じコミット (f601369b9)**。同じ所を持つ:
`mrb_realloc_simple()` のバイト数の引き金 (gc.c 326 行、既定 16 MiB) と、ivar が増えるたびに `mrb_malloc` する shaped な
ivar (variable.c 376 行)。なので「新しい確保をまたいで、arena にも届く所にも無い値を C で持つ」と、ファームウェアでも同じことが
起きうる。ただし VM の誤りではなく、C から値を持つときの決まり (arena に置く) の問題で、picoruby-prism-ast は fmruby-core に
入っていない。`(iv_set|ary_push|hash_set|ary_set)(... ary_pop/ary_shift(...))` の形を fmruby-core の lib・main・PicoRuby の
mrbgems で探したが、ほかには無かった。なお fmruby-core のアプリの idle_gc は `GC.malloc_threshold` を 32 KiB に下げるが、
同時に scheduler_driven (auto_step 無し) にするので、この引き金は確保の場で GC を回さない。

## 取り下げた見立て

- 「picoruby-prism-ast の C ではなく VM の GC (世代別) の誤り」(W2): 誤り。世代別は守るべき値が守られていないことを
  早く表に出しただけ
- 「write barrier の抜け」: 親への書き込みはどれも `mrb_iv_set` / `mrb_ary_push` で barrier を通っていた。抜けていたのは
  barrier ではなく、書く前の値の守り
- 「純 Ruby では再現しない」のは、Ruby から ivar に入れる値は VM の stack (root) にいるため。純 Ruby の最小の再現は作れず、
  作る必要も無い (C の局所変数だけが持つ値がいる場合に限る)

## 見込みと違ったこと

- この mruby では `mrb_malloc` も GC を回しうる (オブジェクトの確保だけではない)。`mrb_iv_set` は shaped な object の ivar を
  増やすたびに新しい塊を取るので、確保をしない関数として扱えない
