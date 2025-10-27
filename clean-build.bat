@echo off
setlocal enabledelayedexpansion

REM Figma插件清空缓存、编译和运行脚本 (Windows版本)
REM 使用方法: clean-build.bat [选项]
REM 选项:
REM   --dev    开发模式（监听文件变化）
REM   --prod   生产模式（默认）
REM   --help   显示帮助信息

set "MODE=prod"
set "PARAM1=%1"

if "%PARAM1%"=="--help" goto :show_help
if "%PARAM1%"=="-h" goto :show_help
if "%PARAM1%"=="--dev" set "MODE=dev"
if "%PARAM1%"=="--prod" set "MODE=prod"
if "%PARAM1%"=="" goto :start_build
if not "%PARAM1%"=="--dev" if not "%PARAM1%"=="--prod" (
    echo 错误: 未知参数 '%PARAM1%'
    echo 使用 --help 查看帮助信息
    exit /b 1
)

:show_help
echo Figma插件清空缓存、编译和运行脚本
echo.
echo 使用方法:
echo   clean-build.bat [选项]
echo.
echo 选项:
echo   --dev     开发模式（监听文件变化）
echo   --prod    生产模式（默认）
echo   --help    显示此帮助信息
echo.
echo 示例:
echo   clean-build.bat          # 生产模式构建
echo   clean-build.bat --dev    # 开发模式构建
echo   clean-build.bat --prod   # 生产模式构建
exit /b 0

:start_build
echo 🚀 开始Figma插件构建流程...

REM 步骤1: 清空缓存和构建目录
echo 📁 步骤1: 清空缓存和构建目录...
if exist "dist" (
    rmdir /s /q "dist"
    echo ✅ 已删除 dist 目录
) else (
    echo ℹ️  dist 目录不存在，跳过删除
)

if exist "node_modules\.cache" (
    rmdir /s /q "node_modules\.cache"
    echo ✅ 已清空 node_modules 缓存
) else (
    echo ℹ️  node_modules\.cache 不存在，跳过清理
)

REM 步骤2: 检查依赖
echo 📦 步骤2: 检查项目依赖...
if not exist "node_modules" (
    echo ⚠️  node_modules 不存在，正在安装依赖...
    where pnpm >nul 2>nul
    if !errorlevel! equ 0 (
        pnpm install
    ) else (
        where yarn >nul 2>nul
        if !errorlevel! equ 0 (
            yarn install
        ) else (
            npm install
        )
    )
    echo ✅ 依赖安装完成
) else (
    echo ✅ 依赖已存在
)

REM 步骤3: 构建项目
if "%MODE%"=="dev" (
    echo 🔧 步骤3: 开发模式构建（监听文件变化）...
    echo 💡 提示: 按 Ctrl+C 停止监听
    npm run build:watch
) else (
    echo 🏗️  步骤3: 生产模式构建...
    npm run build
    
    REM 检查构建结果
    if exist "dist" (
        dir /b "dist" >nul 2>nul
        if !errorlevel! equ 0 (
            echo ✅ 构建成功！
            echo 📁 构建文件位于 dist\ 目录:
            dir /b "dist"
            echo.
            echo 🎉 构建完成！
            echo 📋 下一步操作:
            echo 1. 打开 Figma
            echo 2. 进入 Plugins ^> Development ^> Import plugin from manifest...
            echo 3. 选择项目根目录下的 manifest.json 文件
            echo 4. 插件将自动加载并可以使用
        ) else (
            echo ❌ 构建失败！dist 目录为空
            exit /b 1
        )
    ) else (
        echo ❌ 构建失败！dist 目录不存在
        exit /b 1
    )
)

endlocal
