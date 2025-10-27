# 颜色变量改进文档 - 参考 FigmaToCode 实现

## 改进内容概述

根据 FigmaToCode 项目中 `variableColorName` 的获取方式，对 design-lint 项目中 controller.ts 的颜色变量处理进行了优化。

## 主要改进点

### 1. **使用异步 API 替代同步 API**
   - **之前**: 使用 `figma.variables.getVariableById()` (同步 API)
   - **之后**: 使用 `figma.variables.getVariableByIdAsync()` (异步 API)
   - **原因**: 异步 API 是 Figma 推荐的做法，能提供更好的性能和稳定性

### 2. **添加变量名称规范化**
   - **新增**: `normalizeVariableColorName()` 函数
   - **功能**: 将变量名称中的 `/` 替换为 `-`，将空格替换为 `-`
   - **示例**: 
     - 输入: `Colors/Primary/Blue`
     - 输出: `Colors-Primary-Blue`

### 3. **双层缓存机制**
   - **第一层缓存**: `variableCache` 存储完整的 Variable 对象
   - **第二层缓存**: `variableColorNameCache` 存储规范化的颜色名称
   - **目的**: 提升性能，避免重复获取和规范化相同的变量

### 4. **在 JSON 返回中包含 variableColorName**
   - 修改 `getVariableInfo()` 函数为异步函数
   - 在返回对象中添加规范化的 `variableColorName` 属性
   - 所有变量信息对象现在包含:
     ```javascript
     {
       name: "原始变量名",
       id: "变量ID",
       type: "变量类型",
       value: "变量值",
       variableColorName: "规范化的名称",  // 新增
       valueHex: "十六进制颜色值"  // (仅限 COLOR 类型)
     }
     ```

### 5. **异步递归处理**
   - 将 `nodeToJSON()` 改为异步函数
   - 使用 `Promise.all()` 并行处理子节点
   - 更新所有调用点使用 `await`

## 代码变更详解

### 新增函数

```typescript
// 规范化变量名称 - 替换 "/" 为 "-"，替换空格为 "-"
const normalizeVariableColorName = (variableName: string): string => {
  if (!variableName) return "";
  return variableName.replace(/\//g, "-").replace(/\s+/g, "-");
};

// 获取规范化的变量颜色名称 - 使用缓存提升性能
const getCachedVariableColorName = async (variableId: string): Promise<string> => {
  if (!variableColorNameCache.has(variableId)) {
    try {
      const variable = await getCachedVariable(variableId);
      if (variable && variable.name) {
        const colorName = normalizeVariableColorName(variable.name);
        variableColorNameCache.set(variableId, colorName);
        return colorName;
      }
      return "";
    } catch (error) {
      console.error(`Failed to get variable color name ${variableId}:`, error);
      return "";
    }
  }
  return variableColorNameCache.get(variableId) || "";
};
```

### 修改的函数

#### getVariableInfo() - 从同步改为异步

```typescript
// 从同步函数改为异步函数
async function getVariableInfo(variableId: string): Promise<any> {
  // 使用 getCachedVariable 而不是直接调用 figma.variables.getVariableById
  const variable = await getCachedVariable(variableId);
  
  // 新增：获取规范化的变量颜色名称
  const variableColorName = await getCachedVariableColorName(variableId);
  
  const result = {
    name: variable.name,
    id: variable.id,
    type: variable.resolvedType,
    value: resolvedValue,
    // 新增规范化的变量颜色名称
    ...(variableColorName && { variableColorName }),
    ...(variable.resolvedType === "COLOR" && 
      typeof resolvedValue === "object"
      ? { valueHex: rgbToHex(resolvedValue) }
      : {})
  };
  
  return result;
}
```

#### nodeToJSON() - 支持异步操作

```typescript
// 改为异步函数，支持 await
async function nodeToJSON(
  node: any,
  depth: number = 0,
  maxDepth: number = 10
): Promise<any> {
  // ... 处理填充、描边等变量 (现在使用 await)
  
  // 使用 Promise.all 并行处理子节点
  if ("children" in node && depth < maxDepth) {
    nodeData.children = (
      await Promise.all(
        node.children.map((child: any) => nodeToJSON(child, depth + 1, maxDepth))
      )
    ).filter((child: any) => child !== null);
  }
  
  return nodeData;
}
```

## 性能优势

1. **并行处理**: 使用 `Promise.all()` 并行获取变量信息，而不是串行
2. **缓存优化**: 双层缓存避免重复的异步调用
3. **更好的错误处理**: 异步 API 提供更好的错误管理

## 与 FigmaToCode 的对齐

这个改进确保了 design-lint 中的变量处理方式与 FigmaToCode 一致：

| 方面 | design-lint | FigmaToCode |
|------|-----------|-----------|
| 获取变量 API | `getVariableByIdAsync()` | `getVariableByIdAsync()` |
| 缓存机制 | 双层缓存 | 类似的缓存机制 |
| 名称规范化 | `replace(/\//g, "-").replace(/\s+/g, "-")` | `replaceAll("/", "-").replaceAll(" ", "-")` |
| 存储位置 | `paint.variableColorName` | `paint.variableColorName` |
| 应用场景 | JSON 返回中的颜色变量 | 代码生成中的颜色引用 |

## 测试建议

1. 测试带有颜色变量的节点 JSON 输出
2. 验证 variableColorName 规范化正确（含有"/"和空格的变量名）
3. 检查缓存是否正常工作（相同变量只调用一次）
4. 确保异步操作不会导致超时问题

## 常见问题

### Q: 为什么要规范化变量名称？
A: 规范化后的变量名称可以安全地用于代码生成和 CSS 变量名，避免特殊字符导致的问题。

### Q: 双层缓存会占用很多内存吗？
A: 不会。通常一个页面中的变量数量有限（通常 < 1000），缓存占用的内存可忽略不计。

### Q: 为什么改为异步函数？
A: Figma 推荐使用异步 API，能更好地处理大量变量的情况，避免阻塞主线程。
