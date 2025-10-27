#!/bin/bash

# Figma插件清空缓存、编译和运行脚本
# 使用方法: ./clean-build.sh [选项]
# 选项:
#   --dev    开发模式（监听文件变化）
#   --prod   生产模式（默认）
#   --help   显示帮助信息

set -e  # 遇到错误时退出

# 颜色定义
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# 打印带颜色的消息
print_message() {
    local color=$1
    local message=$2
    echo -e "${color}${message}${NC}"
}

# 显示帮助信息
show_help() {
    echo "Figma插件清空缓存、编译和运行脚本"
    echo ""
    echo "使用方法:"
    echo "  ./clean-build.sh [选项]"
    echo ""
    echo "选项:"
    echo "  --dev     开发模式（监听文件变化）"
    echo "  --prod    生产模式（默认）"
    echo "  --help    显示此帮助信息"
    echo ""
    echo "示例:"
    echo "  ./clean-build.sh          # 生产模式构建"
    echo "  ./clean-build.sh --dev    # 开发模式构建"
    echo "  ./clean-build.sh --prod   # 生产模式构建"
}

# 检查参数
MODE="prod"
if [ "$1" = "--help" ] || [ "$1" = "-h" ]; then
    show_help
    exit 0
elif [ "$1" = "--dev" ]; then
    MODE="dev"
elif [ "$1" = "--prod" ]; then
    MODE="prod"
elif [ -n "$1" ]; then
    print_message $RED "错误: 未知参数 '$1'"
    echo "使用 --help 查看帮助信息"
    exit 1
fi

print_message $BLUE "🚀 开始Figma插件构建流程..."

# 步骤1: 清空缓存和构建目录
print_message $YELLOW "📁 步骤1: 清空缓存和构建目录..."
if [ -d "dist" ]; then
    rm -rf dist
    print_message $GREEN "✅ 已删除 dist 目录"
else
    print_message $YELLOW "ℹ️  dist 目录不存在，跳过删除"
fi

if [ -d "node_modules/.cache" ]; then
    rm -rf node_modules/.cache
    print_message $GREEN "✅ 已清空 node_modules 缓存"
else
    print_message $YELLOW "ℹ️  node_modules/.cache 不存在，跳过清理"
fi

# 步骤2: 检查依赖
print_message $YELLOW "📦 步骤2: 检查项目依赖..."
if [ ! -d "node_modules" ]; then
    print_message $YELLOW "⚠️  node_modules 不存在，正在安装依赖..."
    if command -v pnpm &> /dev/null; then
        pnpm install
    elif command -v yarn &> /dev/null; then
        yarn install
    else
        npm install
    fi
    print_message $GREEN "✅ 依赖安装完成"
else
    print_message $GREEN "✅ 依赖已存在"
fi

# 步骤3: 构建项目
if [ "$MODE" = "dev" ]; then
    print_message $YELLOW "🔧 步骤3: 开发模式构建（监听文件变化）..."
    print_message $BLUE "💡 提示: 按 Ctrl+C 停止监听"
    npm run build:watch
else
    print_message $YELLOW "🏗️  步骤3: 生产模式构建..."
    npm run build
    
    # 检查构建结果
    if [ -d "dist" ] && [ "$(ls -A dist)" ]; then
        print_message $GREEN "✅ 构建成功！"
        print_message $BLUE "📁 构建文件位于 dist/ 目录:"
        ls -la dist/
        echo ""
        print_message $GREEN "🎉 构建完成！"
        print_message $BLUE "📋 下一步操作:"
        echo "1. 打开 Figma"
        echo "2. 进入 Plugins > Development > Import plugin from manifest..."
        echo "3. 选择项目根目录下的 manifest.json 文件"
        echo "4. 插件将自动加载并可以使用"
    else
        print_message $RED "❌ 构建失败！dist 目录为空或不存在"
        exit 1
    fi
fi
