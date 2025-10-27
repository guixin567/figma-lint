# 构建脚本使用说明

本项目提供了多种方式来清空缓存、编译和运行Figma插件。

## 🚀 快速开始

### 方法1: 使用npm脚本（推荐）

```bash
# 清空缓存并生产构建
npm run fresh:start

# 清空缓存并开发构建（监听文件变化）
npm run clean:dev

# 仅清空缓存
npm run clean

# 仅构建（不清空缓存）
npm run build
```

### 方法2: 使用Shell脚本（macOS/Linux）

```bash
# 生产模式构建
./clean-build.sh

# 开发模式构建（监听文件变化）
./clean-build.sh --dev

# 显示帮助信息
./clean-build.sh --help
```

### 方法3: 使用批处理脚本（Windows）

```cmd
REM 生产模式构建
clean-build.bat

REM 开发模式构建（监听文件变化）
clean-build.bat --dev

REM 显示帮助信息
clean-build.bat --help
```

## 📋 脚本功能说明

### npm脚本命令

| 命令 | 功能 | 说明 |
|------|------|------|
| `npm run clean` | 清空缓存 | 删除dist目录和node_modules缓存 |
| `npm run clean:build` | 清空缓存+生产构建 | 清空缓存后执行生产构建 |
| `npm run clean:dev` | 清空缓存+开发构建 | 清空缓存后执行开发构建（监听模式） |
| `npm run fresh:start` | 完整流程 | 清空缓存+生产构建+提示下一步操作 |

### Shell/批处理脚本功能

- ✅ **智能缓存清理**: 自动检测并清理dist目录和node_modules缓存
- ✅ **依赖检查**: 自动检查并安装缺失的依赖
- ✅ **多包管理器支持**: 自动检测pnpm、yarn或npm
- ✅ **彩色输出**: 提供清晰的视觉反馈
- ✅ **错误处理**: 构建失败时提供明确的错误信息
- ✅ **下一步指导**: 构建成功后提供Figma插件导入指导

## 🔧 开发工作流

### 日常开发
```bash
# 启动开发模式（监听文件变化）
npm run clean:dev
# 或
./clean-build.sh --dev
```

### 生产发布
```bash
# 生产构建
npm run fresh:start
# 或
./clean-build.sh
```

## 📁 构建输出

构建完成后，所有文件将输出到 `dist/` 目录：

- `ui.html` - 插件UI界面
- `code.js` - 插件主逻辑代码
- `controller.js` - 控制器代码
- `lintingFunctions.js` - 代码检查功能
- `remoteStyleFunctions.js` - 远程样式功能

## 🎯 在Figma中使用插件

1. 打开Figma
2. 进入 **Plugins** > **Development** > **Import plugin from manifest...**
3. 选择项目根目录下的 `manifest.json` 文件
4. 插件将自动加载并可以使用

## 🛠️ 故障排除

### 常见问题

1. **构建失败**: 检查TypeScript语法错误和依赖是否正确安装
2. **缓存问题**: 使用 `npm run clean` 清空所有缓存
3. **权限问题**: 确保脚本有执行权限（macOS/Linux: `chmod +x clean-build.sh`）

### 手动清理

如果脚本无法正常工作，可以手动清理：

```bash
# 删除构建目录
rm -rf dist

# 删除缓存
rm -rf node_modules/.cache

# 重新安装依赖
rm -rf node_modules
npm install

# 重新构建
npm run build
```

## 📝 注意事项

- 开发模式下，脚本会持续监听文件变化并自动重新构建
- 生产模式下，构建完成后脚本会自动退出
- 建议在开发时使用开发模式，发布时使用生产模式
- 如果使用pnpm或yarn，脚本会自动检测并使用相应的包管理器
