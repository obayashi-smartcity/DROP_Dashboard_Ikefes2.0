# CLAUDE.md

@AGENTS.md

## Claude Code で作業するとき

- このリポジトリの決まりは、上の `AGENTS.md` にまとめている。決まりを変えるときは `AGENTS.md` を直し、ここには Claude Code だけのことを書く。
- 作業を始める前に、当てはまるスキル（`.claude/skills/`）を呼び出す。
- グラフの種類や配色を選ぶときは、Claude Code に付いている `dataviz` スキルも使える。Google スプレッドシートの台帳を直すときは、Google のコネクターと、使えるなら `google-workspace` スキルを使う。どちらもこのリポジトリには入れていない。
- 個人の設定は `.claude/settings.local.json` に書く（git の対象外）。
