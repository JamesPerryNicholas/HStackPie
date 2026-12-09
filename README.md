# HStackPie

多服务器与数据库管理桌面工具，内置 Claude 智能体。Electron + React + TypeScript。

## 功能

**连接管理**
- MySQL / MariaDB、PostgreSQL、SQLite
- SSH 隧道：密码或私钥认证，自动本地端口转发并复用
- 连接颜色标记、编辑、测试、删除
- 侧边栏右键菜单

**查询**
- CodeMirror 6 编辑器，按方言高亮与补全
- `Ctrl+Enter` 运行**选中内容**，未选中则运行全部
- `Shift+Ctrl+F` 格式化 SQL（sql-formatter）
- 多语句脚本：拆分为独立结果集，可在结果标签间切换
- 运行中可取消（MySQL 断开连接 / PostgreSQL `pg_cancel_backend`）
- 查询历史（最近 500 条，可点击回填），记录耗时与行数

**结果与表数据**
- 数据网格：列宽自适应、NULL 高亮、右键复制单元格
- 表数据浏览：分页、每页行数切换、WHERE 过滤、点列头排序
- 行内编辑：基于主键生成 UPDATE，改动高亮，批量提交/撤销
- 无主键的表自动只读，避免误更新
- 复制为 CSV / TSV、导出 CSV/JSON、按行复制 WHERE 条件

**智能体**
- Claude 流式输出，Markdown 渲染（表格、代码块、引用）
- 四种动作：自然语言转 SQL、优化 SQL、解读表结构、分析查询结果
- 自动把当前库表结构作为上下文
- 生成的 SQL 一键填入新查询窗口，可中途停止
- 模型与 effort 可配

**其他**
- `Ctrl+K` 命令面板：搜索表、连接、命令
- `Ctrl+B` 折叠侧栏，`Ctrl+T` 新建查询，`Shift+Ctrl+I` 切换智能体
- 编辑器字号可调

## 开发

```bash
npm install
npm run dev
```

若 Electron 启动报 "Electron failed to install correctly"（启动器检查误判），二进制通常已就绪，直接用：

```bash
./node_modules/electron/dist/electron.exe .
```

## 打包

```bash
npm run dist
```

产物在 `release/`，Windows 为 NSIS 安装包。

## 配置

在「设置」中填入 Anthropic API Key 后启用智能体。Key 与连接口令均保存在
`%APPDATA%\HStackPie\hstackpie-store.json`（权限 0600），不会上传。

> 应用原名 StackPie，首次启动会自动从 `%APPDATA%\StackPie\stackpie-store.json` 迁移配置。

AI 请求只包含表结构 DDL 与你提供的查询结果预览（最多 20 行），不发送整表数据。

## 目录结构

```
src/
  main/
    index.ts          窗口、IPC、查询取消、导出
    store.ts          配置持久化、驱动池、历史
    tunnel.ts         SSH 本地端口转发
    ai.ts             Claude 流式调用与提示词
    drivers/
      base.ts         语句拆分、类型识别、标识符引用
      mysql.ts
      postgres.ts
      sqlite.ts
  preload/index.ts    contextBridge 暴露的类型安全 API
  shared/types.ts     主进程与界面共享类型
  renderer/src/
    App.tsx           应用骨架与快捷键
    lib/store.ts      zustand 状态（标签、数据页、历史）
    components/       Sidebar / QueryView / DataGrid / AiPanel / Panels / Dialogs
```

## 测试

`scripts/e2e-check.mjs` 覆盖建库、建表、插入、查询、分页取数、行更新、命令面板与历史。
`scripts/ai-check.mjs` 验证 AI 流式事件链路（用假 Key 断言错误能正确回传）。
`scripts/check-safety.mjs` 用两个同名表的库验证切换连接后列缓存不会串。

```bash
npm run build
node scripts/e2e-check.mjs
node scripts/ai-check.mjs
node scripts/check-safety.mjs
```

## 安全说明

- 数据库口令以明文存于本机用户目录，请勿在共享电脑保存生产口令。
- 行内编辑依赖主键；表无主键时禁用编辑。
