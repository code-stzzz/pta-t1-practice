# 知序 · PTA T1 真题练习

免费、免登录的静态刷题网站，依据用户提供的第 1—10 次 CCF PTA T1 试卷整理，共 300 道题。

网站发布地址以本仓库的 **Settings → Pages** 和 **Actions → Test and publish GitHub Pages** 成功部署后的实际输出为准。源码上传成功与网站发布成功是两件事。

## 功能

- 按届顺序练习、随机练习、单选／多选筛选。
- 提交后自动判分，显示卷内参考答案与简短补充解析。
- 每卷 30 题、100 分，支持 45／60 分钟模拟，答题卡、漏答提醒、到时交卷和成绩回顾。
- 错题本、收藏、继续上次练习、累计正确率、模拟考试历史。
- 错题分析按知识点统计实答错误、漏答与答对后又答错的情况，可直接复练该组错题。填写 DeepSeek 或 Kimi 的 API Key 后，可生成带题目依据和复测安排的复习报告。
- 本地 JSON 备份导出与恢复；手机、电脑响应式布局。

单选 20×3 分，多选 10×4 分。多选必须全对，少选、多选、错选和漏答得 0 分，这是本站练习计分规则。6 道题保留原卷疑点说明，判分仍使用卷内答案。

本站是个人整理的练习工具，非 CCF 官方平台。补充解析不是原卷内容，不代表官方结论；法律与争议知识点附有参考来源。原始 PDF 不包含在仓库中。

## 本地运行

需要 Node.js，无需安装 npm 依赖：

```sh
npm start
```

打开 http://127.0.0.1:4173 。Windows 也可双击 `启动网站.cmd`。请通过 HTTP 启动，不要直接双击 HTML 文件。

验证题库与评分：

```sh
npm test
```

检查覆盖题库结构、判分、计时、备份恢复，以及错题统计、模型请求格式与错误处理。

## GitHub Pages 发布

1. 在仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。
2. 推送到 `main` 分支会自动运行 `.github/workflows/pages.yml`：先测试，再把 `dist/` 发布到 Pages。
3. 首次或需要重新发布时，也可在 **Actions → Test and publish GitHub Pages → Run workflow** 手动运行。
4. 以发布任务成功后输出的网址为准，再验证匿名打开和手机访问。仓库链接用于查看源码，Pages 链接用于实际刷题。

本项目使用相对资源路径和 hash 路由，适配 `https://用户名.github.io/仓库名/` 的项目站点路径，不需要服务器重写规则。修改分享信息时，更新 `dist/index.html` 的 `og:url` 和 `og:image`。

## 更新题库

网站读取 `dist/data/questions.json`。题目 ID 如 `t1-01-s-01`（第1次单选第1题）和 `t1-01-m-01`（第1次多选第1题）；已发布题目不要改 ID，以便保留历史记录关联。不同届次的重复题分别保留。

`content/build_explanations.py` 保存知识点映射和编辑解析，生成 `content/explanations.json`；所有 300 题都有明确映射。`scripts/import_pdfs.py` 从 PDF 提取题干、选项、答案、页码及源文件哈希，严格检查题数、连续题号、有效选项、答案和题干/卷末答案一致性。

重新导入需要 Python 和 `pypdf`：

```sh
python -m pip install pypdf
python content/build_explanations.py
python scripts/import_pdfs.py --source "你的原始PDF目录"
npm test
```

检查通过并人工复核改动后，再推送 `main`。`content/import-report.json` 记录题源哈希和两处格式清理，不修改原始 PDF。仅调整解析时应修改生成源文件，避免下次导入覆盖。

## 练习记录与隐私

进度、错题、收藏和成绩默认保存在当前浏览器的 `localStorage`，键为 `zhixu-pta-t1:v1`。本地错题统计无需 API Key。

在「我的错题 → 查看错题分析」中选择 DeepSeek 或 Kimi，填写该服务商的 API Key，再点「发送错题并生成报告」。浏览器使用 HTTPS 直连所选服务商，发送错题本的知识点统计，以及最多 24 道代表题的题干、选项、参考答案与对应作答记录。密钥仅用于当前请求，报告在当前页面会话内查看。费用按各服务商的 API 账户结算。

更换网址、浏览器、设备，或从另一个 App 的内置浏览器打开，不会自动同步记录；清理网站数据会删除记录。迁移网址前请先导出备份，在新网址恢复。恢复操作会替换当前浏览器记录，建议先备份。

题库与答案在前端公开，适合自主学习，不作为正式考试或防作弊系统。
