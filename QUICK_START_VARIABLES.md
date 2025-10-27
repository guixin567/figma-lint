# Design-Lint 颜色变量快速参考指南

## 📋 快速总结

design-lint 的 JSON 导出现在包含规范化的颜色变量名称 (`variableColorName`)，与 FigmaToCode 项目对齐。

## 🎯 JSON 返回示例

### 之前（同步 API）
```json
{
  "id": "node123",
  "name": "Button",
  "fillVariable": {
    "name": "Colors/Primary/Blue",
    "id": "var123",
    "type": "COLOR",
    "value": { "r": 0, "g": 0.5, "b": 1 }
  }
}
```

### 之后（异步 API + 规范化）
```json
{
  "id": "node123",
  "name": "Button",
  "fillVariable": {
    "name": "Colors/Primary/Blue",
    "id": "var123",
    "type": "COLOR",
    "value": { "r": 0, "g": 0.5, "b": 1 },
    "variableColorName": "Colors-Primary-Blue",
    "valueHex": "#0080FF"
  }
}
```

## 🔄 规范化规则

| 输入 | 输出 |
|------|------|
| `Colors/Primary/Blue` | `Colors-Primary-Blue` |
| `Button Active State` | `Button-Active-State` |
| `Shadow / Drop` | `Shadow---Drop` |
| `Opacity 50%` | `Opacity-50%` |

## 📦 返回对象结构

变量信息对象的完整结构：

```typescript
{
  // 原始变量名称
  name: string;
  
  // Figma 变量 ID
  id: string;
  
  // 变量类型 (COLOR, FLOAT, BOOLEAN, STRING)
  type: string;
  
  // 解析后的值
  value: any;
  
  // 规范化的颜色名称 (仅在有值时存在)
  variableColorName?: string;
  
  // 十六进制颜色值 (仅限 COLOR 类型)
  valueHex?: string;
}
```

## 🚀 性能优化

### 双层缓存机制

```
请求 Variable ID "var123"
    ↓
检查 variableCache 中是否存在
    ↓ (不存在)
异步获取: getVariableByIdAsync("var123")
    ↓
存储到 variableCache
    ↓
检查 variableColorNameCache 中是否存在
    ↓ (不存在)
规范化变量名称
    ↓
存储到 variableColorNameCache
    ↓
返回结果

下一次请求相同的 ID:
    ↓
直接从缓存返回 ✨
```

## 🔗 整合点

### 1. 填充颜色变量
```
node.boundVariables.fills[0] → getVariableInfo() → variableColorName
```

### 2. 描边颜色变量
```
node.boundVariables.strokes[0] → getVariableInfo() → variableColorName
```

### 3. 文本颜色变量
```
node.boundVariables.fills[0] (TEXT node) → getVariableInfo() → variableColorName
```

### 4. 效果变量
```
node.boundVariables.effects[0] → getVariableInfo() → variableColorName
```

### 5. 不透明度变量
```
node.boundVariables.opacity → getVariableInfo() → variableColorName
```

## 🛠️ 调试技巧

### 查看缓存状态

在浏览器控制台中调试时，可以查看缓存的填充情况：

```javascript
// 添加临时日志到 getCachedVariable
console.log(`缓存命中率: ${cacheHits} / ${totalRequests}`);
```

### 追踪变量规范化

查找日志中的规范化过程：

```
[JSON] 🔍 尝试获取变量: var123456
[JSON] ✅ 变量获取结果: 找到
[JSON] 📊 可用模式: ['Default']
[JSON] 📦 变量值: {r: 0, g: 0.5, b: 1}
[JSON] ✨ 变量信息完整: {name: "Colors/Primary/Blue", variableColorName: "Colors-Primary-Blue", ...}
```

## ⚠️ 常见陷阱

### 1. 等等...为什么 variableColorName 为空？

**可能原因**:
- 变量不存在或无法访问
- API 调用失败
- 变量名称为空字符串

**解决方案**: 检查浏览器控制台中的错误日志

### 2. 缓存导致过期数据

如果修改了变量名称，缓存不会自动更新。需要刷新页面重新获取。

### 3. 异步操作超时

大型设计文件（>10000个节点）可能需要更长时间。不要中断操作。

## 📚 相关文件

- `src/plugin/controller.ts` - 主要实现
- `VARIABLE_COLOR_NAME_IMPROVEMENT.md` - 详细改进文档
- FigmaToCode 项目 - 参考实现

## ✅ 验证清单

部署前检查:

- [ ] 修改了变量名称后测试 JSON 导出
- [ ] 验证 variableColorName 规范化正确
- [ ] 确认缓存正常工作（相同变量只查询一次）
- [ ] 大文件性能测试（>5000 节点）
- [ ] 不同浏览器兼容性测试

