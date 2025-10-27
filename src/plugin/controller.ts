import {
  checkRadius,
  newCheckStrokes,
  checkType,
  newCheckFills,
  newCheckEffects,
  determineFill,
  gradientToCSS
  // customCheckTextFills,
  // uncomment this as an example of a custom lint function ^
} from "./lintingFunctions";

import { fetchRemoteStyles, groupLibrary } from "./remoteStyleFunctions";
import {
  getLocalPaintStyles,
  getLocalTextStyles,
  getLocalEffectStyles
} from "./styles";

figma.showUI(__html__, { width: 880, height: 600 });

let borderRadiusArray = [0, 2, 4, 8, 16, 24, 32];
let originalNodeTree: readonly any[] = [];
let lintVectors = false;
let localStylesLibrary = {};

// ===== 变量缓存机制 - FigmaToCode风格优化 =====
// 使用异步API (getVariableByIdAsync) 替代同步API，并添加缓存防止重复查询
const variableCache = new Map<string, any>();
// 变量名称缓存 - 缓存规范化的变量名称
const variableColorNameCache = new Map<string, string>();

const getCachedVariable = async (id: string) => {
  if (!variableCache.has(id)) {
    try {
      // Check if the async API is available
      if (
        !figma.variables ||
        typeof figma.variables.getVariableByIdAsync !== "function"
      ) {
        console.warn(`Variables API getVariableByIdAsync is not available`);
        return null;
      }

      const variable = await figma.variables.getVariableByIdAsync(id);
      variableCache.set(id, variable);
    } catch (error) {
      console.error(`Failed to fetch variable ${id}:`, error);
      return null;
    }
  }
  return variableCache.get(id);
};

/**
 * 规范化变量名称 - 参考 FigmaToCode 实现
 * 替换 "/" 为 "-"，替换空格为 "-"
 */
const normalizeVariableColorName = (variableName: string): string => {
  if (!variableName) return "";
  return variableName.replace(/\//g, "-").replace(/\s+/g, "-");
};

/**
 * 获取规范化的变量颜色名称 - 使用缓存提升性能
 */
const getCachedVariableColorName = async (
  variableId: string
): Promise<string> => {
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

// ===== 结束缓存机制 =====

// Styles used in our page
let usedRemoteStyles = {
  name: "Remote Styles",
  fills: [],
  strokes: [],
  text: [],
  effects: []
};

// Variables object we'll use for storing all the variables
// found in our page.
let variablesInUse = {
  name: "Variables",
  variables: []
};

let colorVariables;
let variablesWithGroupedConsumers;

figma.skipInvisibleInstanceChildren = true;

// Function to generate a UUID
// This way we can store ignored errors per document rather than
// sharing ignored errors across all documents.
function generateUUID() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function(c) {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function getDocumentUUID() {
  // Try to get the UUID from the document's plugin data
  let uuid = figma.root.getPluginData("documentUUID");

  // If the UUID does not exist (empty string), generate a new one and store it
  if (!uuid) {
    uuid = generateUUID();
    figma.root.setPluginData("documentUUID", uuid);
  }

  return uuid;
}

// Set the unique ID we use for client storage.
const documentUUID = getDocumentUUID();

figma.on("documentchange", _event => {
  // When a change happens in the document
  // send a message to the plugin to look for changes.'
  figma.ui.postMessage({
    type: "change"
  });
});

figma.ui.onmessage = async msg => {
  if (msg.type === "close") {
    figma.closePlugin();
  }

  if (msg.type === "step-2") {
    let layer = figma.getNodeById(msg.id);
    let layerArray = [];

    // Using figma UI selection and scroll to viewport requires an array.
    layerArray.push(layer);

    // Moves the layer into focus and selects so the user can update it.
    // uncomment the line below if you want to notify something has been selected.
    // figma.notify(`Layer ${layer.name} selected`, { timeout: 750 });
    figma.currentPage.selection = layerArray;
    figma.viewport.scrollAndZoomIntoView(layerArray);

    let layerData = JSON.stringify(layer, [
      "id",
      "name",
      "description",
      "fills",
      "key",
      "type",
      "remote",
      "paints",
      "fontName",
      "fontSize",
      "font"
    ]);

    figma.ui.postMessage({
      type: "step-2-complete",
      message: layerData
    });
  }

  // Fetch a specific node by ID.
  if (msg.type === "fetch-layer-data") {
    let layer = figma.getNodeById(msg.id);
    let layerArray = [];

    // Using figma UI selection and scroll to viewport requires an array.
    layerArray.push(layer);

    // Moves the layer into focus and selects so the user can update it.
    // uncomment the line below if you want to notify something has been selected.
    // figma.notify(`Layer ${layer.name} selected`, { timeout: 750 });
    figma.currentPage.selection = layerArray;
    figma.viewport.scrollAndZoomIntoView(layerArray);

    let layerData = JSON.stringify(layer, [
      "id",
      "name",
      "description",
      "fills",
      "key",
      "type",
      "remote",
      "paints",
      "fontName",
      "fontSize",
      "font"
    ]);

    figma.ui.postMessage({
      type: "fetched layer",
      message: layerData
    });
  }

  // Called when an update in the Figma file happens
  // so we can check what changed.
  if (msg.type === "update-errors") {
    figma.ui.postMessage({
      type: "updated errors",
      errors: lint(originalNodeTree, msg.libraries)
    });
  }

  // Used only to update the styles page when its selected.
  async function handleUpdateStylesPage() {
    const resetRemoteStyles = {
      name: "Remote Styles",
      fills: [],
      strokes: [],
      text: [],
      effects: []
    };

    await fetchRemoteStyles(resetRemoteStyles);

    const libraryWithGroupedConsumers = groupLibrary(resetRemoteStyles);

    (libraryWithGroupedConsumers as any).fills.sort((a: any, b: any) =>
      a.name.localeCompare(b.name)
    );
    (libraryWithGroupedConsumers as any).text.sort((a: any, b: any) =>
      a.name.localeCompare(b.name)
    );
    (libraryWithGroupedConsumers as any).strokes.sort((a: any, b: any) =>
      a.name.localeCompare(b.name)
    );
    (libraryWithGroupedConsumers as any).effects.sort((a: any, b: any) =>
      a.name.localeCompare(b.name)
    );

    figma.ui.postMessage({
      type: "remote-styles-imported",
      message: libraryWithGroupedConsumers
    });
  }

  // Updates all the styles listed on the styles page.
  if (msg.type === "update-styles-page") {
    handleUpdateStylesPage();
  }

  // Fetch the current page JSON data for AI UI generation
  if (msg.type === "fetch-page-json") {
    try {
      // Get all nodes on the current page or the selected nodes
      const nodes =
        msg.useSelection && figma.currentPage.selection.length > 0
          ? figma.currentPage.selection
          : figma.currentPage.children;

      // Helper function to convert node to serializable JSON
      async function nodeToJSON(
        node: any,
        depth: number = 0,
        maxDepth: number = 10
      ): Promise<any> {
        // Prevent infinite recursion and keep data manageable
        if (depth > maxDepth || !node) {
          return null;
        }

        // Helper function to convert RGB color to hex format
        function rgbToHex(color: any): string {
          if (!color) return "#000000";
          const r = Math.round(color.r * 255)
            .toString(16)
            .padStart(2, "0");
          const g = Math.round(color.g * 255)
            .toString(16)
            .padStart(2, "0");
          const b = Math.round(color.b * 255)
            .toString(16)
            .padStart(2, "0");
          const a = color.a !== undefined ? Math.round(color.a * 255) : 255;
          if (a < 255) {
            return `#${r}${g}${b}${a.toString(16).padStart(2, "0")}`;
          }
          return `#${r}${g}${b}`.toUpperCase();
        }

        // Helper function to convert fills array to hex colors
        function fillsToHex(fills: any[]): any[] {
          if (!fills) return [];
          return fills.map(fill => {
            if (fill.type === "SOLID" && fill.color) {
              return {
                type: fill.type,
                color: rgbToHex(fill.color),
                colorRgba: fill.color
                  ? `rgba(${Math.round(fill.color.r * 255)}, ${Math.round(
                      fill.color.g * 255
                    )}, ${Math.round(fill.color.b * 255)}, ${fill.color.a ||
                      1})`
                  : "rgba(0, 0, 0, 1)",
                opacity: fill.opacity
              };
            } else if (fill.type === "IMAGE") {
              return {
                type: fill.type,
                imageHash: fill.imageHash
              };
            } else if (
              fill.type === "GRADIENT_LINEAR" ||
              fill.type === "GRADIENT_RADIAL" ||
              fill.type === "GRADIENT_ANGULAR" ||
              fill.type === "GRADIENT_DIAMOND"
            ) {
              return {
                type: fill.type,
                gradientStops: fill.gradientStops
                  ? fill.gradientStops.map((stop: any) => ({
                      color: rgbToHex(stop.color),
                      colorRgba: `rgba(${Math.round(
                        stop.color.r * 255
                      )}, ${Math.round(stop.color.g * 255)}, ${Math.round(
                        stop.color.b * 255
                      )}, ${stop.color.a || 1})`,
                      position: stop.position
                    }))
                  : []
              };
            }
            return fill;
          });
        }

        // Helper function to get variable information from bound variables
        async function getVariableInfo(variableId: string): Promise<any> {
          console.log(`[JSON] 🔍 尝试获取变量: ${variableId}`);
          try {
            // 使用异步 API 获取变量对象
            const variable = await getCachedVariable(variableId);
            console.log(
              `[JSON] ✅ 变量获取结果:`,
              variable ? "找到" : "为null"
            );

            if (!variable) {
              console.warn(`[JSON] ⚠️ 变量为null - ID: ${variableId}`);
              return null;
            }

            const modes = Object.keys(variable.valuesByMode);
            console.log(`[JSON] 📊 可用模式:`, modes);

            const resolvedValue = variable.valuesByMode[modes[0]];
            console.log(`[JSON] 📦 变量值:`, resolvedValue);

            // 获取规范化的变量颜色名称
            const variableColorName = await getCachedVariableColorName(
              variableId
            );

            const result = {
              name: variable.name,
              id: variable.id,
              type: variable.resolvedType,
              value: resolvedValue,
              // 添加规范化的变量颜色名称 - FigmaToCode 风格
              ...(variableColorName && { variableColorName }),
              ...(variable.resolvedType === "COLOR" &&
              typeof resolvedValue === "object"
                ? { valueHex: rgbToHex(resolvedValue) }
                : {})
            };

            console.log(`[JSON] ✨ 变量信息完整:`, result);
            return result;
          } catch (e) {
            console.error(`[JSON] 💥 获取变量信息错误:`, e);
            return null;
          }
        }

        const nodeData: any = {
          id: node.id,
          name: node.name,
          type: node.type,
          visible: node.visible
        };

        console.log(`[JSON] 📄 处理节点: ${node.name} (${node.type})`);

        // Add position and size for design nodes
        if ("x" in node && "y" in node) {
          nodeData.x = node.x;
          nodeData.y = node.y;
        }
        if ("width" in node && "height" in node) {
          nodeData.width = node.width;
          nodeData.height = node.height;
        }

        // Add rotation if present
        if ("rotation" in node && node.rotation) {
          nodeData.rotation = node.rotation;
        }

        // Add fill information with hex colors and variable names
        if ("fills" in node && node.fills) {
          nodeData.fills = fillsToHex(node.fills);
          console.log(`[JSON] 🎨 填充色数量: ${node.fills.length}`);

          // Add fill variable information if available
          if (node.boundVariables && node.boundVariables.fills) {
            console.log(
              `[JSON] 🎯 检测到 boundVariables.fills:`,
              node.boundVariables.fills
            );
            try {
              const fillVariable = node.boundVariables.fills[0];
              console.log(`[JSON] 📌 第一个填充变量:`, fillVariable);

              if (fillVariable && fillVariable.id) {
                console.log(`[JSON] 🆔 填充变量ID: ${fillVariable.id}`);
                const variableInfo = await getVariableInfo(fillVariable.id);
                if (variableInfo) {
                  nodeData.fillVariable = variableInfo;
                  console.log(`[JSON] ✅ 填充变量已添加到节点数据`);
                } else {
                  console.warn(`[JSON] ⚠️ getVariableInfo 返回null`);
                }
              } else {
                console.warn(`[JSON] ⚠️ 填充变量中没有ID:`, fillVariable);
              }
            } catch (e) {
              console.error(`[JSON] 💥 提取填充变量错误:`, e);
            }
          } else {
            console.log(`[JSON] ℹ️ 没有 boundVariables.fills`);
          }
        }

        // Add stroke information with hex colors and variable names
        if ("strokes" in node && node.strokes) {
          nodeData.strokes = fillsToHex(node.strokes);
          console.log(`[JSON] 🖌️ 描边数量: ${node.strokes.length}`);

          // Add stroke variable information if available
          if (node.boundVariables && node.boundVariables.strokes) {
            console.log(
              `[JSON] 🎯 检测到 boundVariables.strokes:`,
              node.boundVariables.strokes
            );
            try {
              const strokeVariable = node.boundVariables.strokes[0];
              console.log(`[JSON] 📌 第一个描边变量:`, strokeVariable);

              if (strokeVariable && strokeVariable.id) {
                console.log(`[JSON] 🆔 描边变量ID: ${strokeVariable.id}`);
                const variableInfo = await getVariableInfo(strokeVariable.id);
                if (variableInfo) {
                  nodeData.strokeVariable = variableInfo;
                  console.log(`[JSON] ✅ 描边变量已添加到节点数据`);
                } else {
                  console.warn(`[JSON] ⚠️ getVariableInfo 返回null`);
                }
              } else {
                console.warn(`[JSON] ⚠️ 描边变量中没有ID:`, strokeVariable);
              }
            } catch (e) {
              console.error(`[JSON] 💥 提取描边变量错误:`, e);
            }
          } else {
            console.log(`[JSON] ℹ️ 没有 boundVariables.strokes`);
          }
        }

        // Add text content and style
        if (node.type === "TEXT") {
          console.log(`[JSON] 📝 文本节点: "${node.characters}"`);
          nodeData.characters = node.characters;
          nodeData.fontSize = node.fontSize;
          nodeData.fontName = node.fontName;
          nodeData.textAlignHorizontal = node.textAlignHorizontal;
          nodeData.textAlignVertical = node.textAlignVertical;
          nodeData.lineHeight = node.lineHeight;
          nodeData.letterSpacing = node.letterSpacing;
          nodeData.textDecoration = node.textDecoration;

          // Add text color information
          if (node.fills && node.fills.length > 0) {
            const textFill = node.fills[0];
            if (textFill && textFill.type === "SOLID" && textFill.color) {
              nodeData.textColor = {
                hex: rgbToHex(textFill.color),
                rgba: `rgba(${Math.round(textFill.color.r * 255)}, ${Math.round(
                  textFill.color.g * 255
                )}, ${Math.round(textFill.color.b * 255)}, ${textFill.color.a ||
                  1})`
              };
              console.log(
                `[JSON] 🎨 文本颜色: ${
                  nodeData.textColor.hex
                } ${textFill.toString()}`
              );
            }
          }

          // Add text variable information
          if (node.boundVariables) {
            console.log(`[JSON] 🎯 文本节点有 boundVariables`);
            const textVariables: any = {};

            // Check for color variable
            if (node.boundVariables.fills) {
              console.log(`[JSON] 🔍 检查文本颜色变量`);
              try {
                const colorVariable = node.boundVariables.fills[0];
                if (colorVariable && colorVariable.id) {
                  console.log(`[JSON] 🆔 文本颜色变量ID: ${colorVariable.id}`);
                  const variableInfo = await getVariableInfo(colorVariable.id);
                  if (variableInfo) {
                    textVariables.color = variableInfo;
                    console.log(`[JSON] ✅ 文本颜色变量已添加`);
                  }
                }
              } catch (e) {
                console.error(`[JSON] 💥 提取文本颜色变量错误:`, e);
              }
            }

            // Check for font size variable
            if (node.boundVariables.fontSize) {
              console.log(`[JSON] 🔍 检查字体大小变量`);
              try {
                const fontSizeVariable = node.boundVariables.fontSize;
                if (fontSizeVariable && fontSizeVariable.id) {
                  console.log(
                    `[JSON] 🆔 字体大小变量ID: ${fontSizeVariable.id}`
                  );
                  const variableInfo = await getVariableInfo(
                    fontSizeVariable.id
                  );
                  if (variableInfo) {
                    textVariables.fontSize = variableInfo;
                    console.log(`[JSON] ✅ 字体大小变量已添加`);
                  }
                }
              } catch (e) {
                console.error(`[JSON] 💥 提取字体大小变量错误:`, e);
              }
            }

            if (Object.keys(textVariables).length > 0) {
              nodeData.textVariables = textVariables;
              console.log(
                `[JSON] 📦 文本变量总数: ${Object.keys(textVariables).length}`
              );
            }
          } else {
            console.log(`[JSON] ℹ️ 文本节点没有 boundVariables`);
          }
        }

        // Add corner radius information
        if ("cornerRadius" in node) {
          nodeData.cornerRadius = node.cornerRadius;
        }

        // Add opacity information with variable if available
        if ("opacity" in node && node.opacity !== 1) {
          nodeData.opacity = node.opacity;
          console.log(`[JSON] 👁️ 不透明度: ${node.opacity}`);

          // Add opacity variable information if available
          if (node.boundVariables && node.boundVariables.opacity) {
            console.log(`[JSON] 🎯 检测到 boundVariables.opacity`);
            try {
              const opacityVariable = node.boundVariables.opacity;
              if (opacityVariable && opacityVariable.id) {
                console.log(`[JSON] 🆔 不透明度变量ID: ${opacityVariable.id}`);
                const variableInfo = await getVariableInfo(opacityVariable.id);
                if (variableInfo) {
                  nodeData.opacityVariable = variableInfo;
                  console.log(`[JSON] ✅ 不透明度变量已添加`);
                }
              }
            } catch (e) {
              console.error(`[JSON] 💥 提取不透明度变量错误:`, e);
            }
          }
        }

        // Add blending mode
        if ("blendMode" in node && node.blendMode !== "PASS_THROUGH") {
          nodeData.blendMode = node.blendMode;
        }

        // Add effects (shadows, blurs) with hex colors
        if ("effects" in node && node.effects && node.effects.length > 0) {
          console.log(`[JSON] ✨ 效果数量: ${node.effects.length}`);
          nodeData.effects = node.effects.map((effect: any) => {
            const effectData: any = {
              type: effect.type,
              radius: effect.radius,
              visible: effect.visible
            };

            if (effect.color) {
              effectData.color = {
                hex: rgbToHex(effect.color),
                rgba: `rgba(${Math.round(effect.color.r * 255)}, ${Math.round(
                  effect.color.g * 255
                )}, ${Math.round(effect.color.b * 255)}, ${effect.color.a ||
                  1})`
              };
            }

            if (effect.offset) {
              effectData.offset = effect.offset;
            }

            if (effect.spread !== undefined) {
              effectData.spread = effect.spread;
            }

            return effectData;
          });

          // Add effect variable information if available
          if (node.boundVariables && node.boundVariables.effects) {
            console.log(`[JSON] 🎯 检测到 boundVariables.effects`);
            try {
              const effectVariable = node.boundVariables.effects[0];
              if (effectVariable && effectVariable.id) {
                console.log(`[JSON] 🆔 效果变量ID: ${effectVariable.id}`);
                const variableInfo = await getVariableInfo(effectVariable.id);
                if (variableInfo) {
                  nodeData.effectVariable = variableInfo;
                  console.log(`[JSON] ✅ 效果变量已添加`);
                }
              }
            } catch (e) {
              console.error(`[JSON] 💥 提取效果变量错误:`, e);
            }
          }
        }

        // Add constraints
        if ("constraints" in node) {
          nodeData.constraints = node.constraints;
        }

        // Recursively add children
        if ("children" in node && depth < maxDepth) {
          console.log(`[JSON] 👶 处理子节点数: ${node.children.length}`);
          nodeData.children = (
            await Promise.all(
              node.children.map((child: any) =>
                nodeToJSON(child, depth + 1, maxDepth)
              )
            )
          ).filter((child: any) => child !== null);
        }

        console.log(`[JSON] ✨ 节点处理完成: ${node.name}`);
        return nodeData;
      }

      // Convert all nodes to JSON
      const pageJSON = {
        pageName: figma.currentPage.name,
        nodeCount: nodes.length,
        nodes: (
          await Promise.all(nodes.map((node: any) => nodeToJSON(node)))
        ).filter((node: any) => node !== null),
        generatedAt: new Date().toISOString()
      };

      figma.ui.postMessage({
        type: "page-json-fetched",
        data: pageJSON,
        dataString: JSON.stringify(pageJSON, null, 2)
      });
    } catch (error) {
      console.error("Error fetching page JSON:", error);
      figma.ui.postMessage({
        type: "page-json-error",
        error: error.message
      });
    }
  }

  // Notify the user of an issue.
  if (msg.type === "notify-user") {
    figma.notify(msg.message, { timeout: 1000 });
  }

  // Updates client storage with a new ignored error
  // when the user selects "ignore" from the context menu
  if (msg.type === "update-storage") {
    let arrayToBeStored = JSON.stringify(msg.storageArray);
    figma.clientStorage.setAsync(documentUUID, arrayToBeStored);
  }

  // Clears all ignored errors
  // invoked from the settings menu
  if (msg.type === "update-storage-from-settings") {
    let arrayToBeStored = JSON.stringify(msg.storageArray);
    figma.clientStorage.setAsync(documentUUID, arrayToBeStored);

    figma.ui.postMessage({
      type: "reset storage",
      storage: arrayToBeStored
    });

    figma.notify("Cleared ignored errors", { timeout: 1000 });
  }

  // Remembers the last tab selected in the UI and sets it
  // to be active (layers vs error by category view)
  if (msg.type === "update-active-page-in-settings") {
    let pageToBeStored = JSON.stringify(msg.page);
    figma.clientStorage.setAsync("storedActivePage", pageToBeStored);
  }

  // Changes the linting rules, invoked from the settings menu
  if (msg.type === "update-lint-rules-from-settings") {
    lintVectors = msg.boolean;
  }

  // For when the user updates the border radius values to lint from the settings menu.
  if (msg.type === "update-border-radius") {
    let newRadiusArray = null;
    if (typeof msg.radiusValues === "string") {
      let newString = msg.radiusValues.replace(/\s+/g, "");
      newRadiusArray = newString.split(",");
      newRadiusArray = newRadiusArray
        .filter(x => x.trim().length && !isNaN(x))
        .map(Number);

      // Most users won't add 0 to the array of border radius so let's add it in for them.
      if (newRadiusArray.indexOf(0) === -1) {
        newRadiusArray.unshift(0);
      }
    } else {
      newRadiusArray = msg.radiusValues;
    }

    // Update the array we pass into checkRadius for linting.
    newRadiusArray = newRadiusArray.sort((a, b) => a - b);
    borderRadiusArray = newRadiusArray;

    // Save this value in client storage.
    let radiusToBeStored = JSON.stringify(borderRadiusArray);
    figma.clientStorage.setAsync("storedRadiusValues", radiusToBeStored);

    figma.ui.postMessage({
      type: "fetched border radius",
      storage: JSON.stringify(borderRadiusArray)
    });

    figma.notify("Saved border radius, this can be changed in settings", {
      timeout: 1500
    });
  }

  if (msg.type === "reset-border-radius") {
    borderRadiusArray = [0, 2, 4, 8, 16, 24, 32];
    figma.clientStorage.setAsync("storedRadiusValues", []);

    figma.ui.postMessage({
      type: "fetched border radius",
      storage: JSON.stringify(borderRadiusArray)
    });

    figma.notify("Reset border radius value", { timeout: 1000 });
  }

  // Function to check if a style key exists locally for text layers.
  function isStyleKeyLocal(styleKey) {
    const localStyles = figma.getLocalTextStyles();

    for (const style of localStyles) {
      if (style.key === styleKey) {
        return true;
      }
    }

    return false;
  }

  // Check if a style key exists in use, like local styles but checks remote styles too.
  function isStyleInUse(styleId) {
    const style = figma.getStyleById(styleId);
    return style !== null;
  }

  // If a style is local, we can apply it
  function applyLocalStyle(node, styleId) {
    // const localStyles = figma.getLocalTextStyles();
    // const style = localStyles.find(style => style.key === styleKey);
    node.textStyleId = styleId;
  }

  // Some styles are remote so we need to import them first.
  async function applyRemoteStyle(node, importedStyle) {
    try {
      node.textStyleId = importedStyle.id;
    } catch (error) {
      console.error("Error applying remote style:", error);
    }
  }

  // Called from BulkErrorList when updating matching styles
  // or applying suggestion styles.
  if (msg.type === "apply-styles") {
    function applyLocalFillStyle(node, styleId) {
      node.fillStyleId = styleId;
    }

    function applyLocalStrokeStyle(node, styleId) {
      node.strokeStyleId = styleId;
    }

    function applyLocalEffectStyle(node, styleId) {
      node.effectStyleId = styleId;
    }

    async function applyStylesToNodes(field, index) {
      const styleKey = msg.error[field][index].key;
      const styleId = msg.error[field][index].id;

      if (
        (msg.error.type === "text" && isStyleInUse(styleId)) ||
        (msg.error.type === "text" && isStyleKeyLocal(styleKey))
      ) {
        for (const nodeId of msg.error.nodes) {
          const node = figma.getNodeById(nodeId);

          if (node && node.type === "TEXT") {
            applyLocalStyle(node, styleId);
          }
        }
      } else if (
        (msg.error.type === "fill" && isStyleInUse(styleId)) ||
        (msg.error.type === "fill" && isStyleKeyLocal(styleKey))
      ) {
        for (const nodeId of msg.error.nodes) {
          const node = figma.getNodeById(nodeId);

          if (node) {
            applyLocalFillStyle(node, styleId);
          }
        }
      } else if (
        (msg.error.type === "stroke" && isStyleInUse(styleId)) ||
        (msg.error.type === "stroke" && isStyleKeyLocal(styleKey))
      ) {
        for (const nodeId of msg.error.nodes) {
          const node = figma.getNodeById(nodeId);

          if (node) {
            applyLocalStrokeStyle(node, styleId);
          }
        }
      } else if (
        (msg.error.type === "effects" && isStyleInUse(styleId)) ||
        (msg.error.type === "effects" && isStyleKeyLocal(styleKey))
      ) {
        for (const nodeId of msg.error.nodes) {
          const node = figma.getNodeById(nodeId);

          if (node) {
            applyLocalEffectStyle(node, styleId);
          }
        }
      } else {
        // Import the remote style
        let importedStyle;
        try {
          importedStyle = await figma.importStyleByKeyAsync(styleKey);
        } catch (error) {
          if (!error.message.includes("Cannot find style")) {
            console.error("Error importing style:", error);
          }
        }

        // Apply the imported style to all layers
        if (importedStyle) {
          const batchSize = 10;
          for (let i = 0; i < msg.error.nodes.length; i += batchSize) {
            const batch = msg.error.nodes.slice(i, i + batchSize);
            for (const nodeId of batch) {
              const node = figma.getNodeById(nodeId);

              if (node && node.type === "TEXT" && msg.error.type === "text") {
                await applyRemoteStyle(node, importedStyle);
              } else if (
                node &&
                msg.error.type === "fill" &&
                "fillStyleId" in node
              ) {
                (node as any).fillStyleId = importedStyle.id;
              } else if (
                node &&
                msg.error.type === "stroke" &&
                "strokeStyleId" in node
              ) {
                (node as any).strokeStyleId = importedStyle.id;
              }
            }
            await delay(3);
          }
        }
      }
    }
    // we pass in suggestions or messages as fields
    // index is which of the multiple styles they chose from in the suggestions array.
    applyStylesToNodes(msg.field, msg.index);
    figma.notify(`Fixed ${msg.count} missing ${msg.error.type} styles`, {
      timeout: 500
    });
  }

  if (msg.type === "select-multiple-layers") {
    const layerArray = msg.nodeArray;
    let nodesToBeSelected = [];

    layerArray.forEach(item => {
      let layer = figma.getNodeById(item);
      // Using selection and viewport requires an array.
      nodesToBeSelected.push(layer);
    });

    // Moves the layer into focus and selects so the user can update it.
    figma.currentPage.selection = nodesToBeSelected;
    figma.viewport.scrollAndZoomIntoView(nodesToBeSelected);
    figma.notify(`${nodesToBeSelected.length} layers selected`, {
      timeout: 750
    });
  }

  function createPaintStyleFromNode(node, nodeArray, title) {
    // Check if the node has at least one fill
    if (node.fills && node.fills.length > 0) {
      // Get the first fill of the node
      const fill = node.fills[0];
      let currentFill = determineFill(node.fills);

      // Create a new paint style based on the fill properties of the node
      const newPaintStyle = figma.createPaintStyle();

      // Set the name and paint of the new paint style
      if (title !== "") {
        newPaintStyle.name = title;
      } else {
        newPaintStyle.name = `New Fill - ${currentFill}`;
      }

      newPaintStyle.paints = [fill];

      // Apply the new style to all of the layers the error exists on
      for (const node of nodeArray) {
        const layer = figma.getNodeById(node);

        if ("fillStyleId" in layer) {
          (layer as any).fillStyleId = newPaintStyle.id;
        }
      }

      // Notify the user that the paint style has been created and applied
      figma.notify(
        `Fill style created and applied to ${nodeArray.length} layers`
      );
    }
  }

  function roundToDecimalPlaces(value, decimalPlaces) {
    const multiplier = Math.pow(10, decimalPlaces);
    return Math.round(value * multiplier) / multiplier;
  }

  function createStrokeStyleFromNode(node, nodeArray, title) {
    if (node.strokes && node.strokes.length > 0) {
      const stroke = node.strokes[0];

      const newStrokeStyle = figma.createPaintStyle();

      newStrokeStyle.name = "New Stroke Style";

      if (title !== "") {
        newStrokeStyle.name = title;
      } else {
        newStrokeStyle.name = "New Stroke Style";
      }

      newStrokeStyle.paints = [stroke];

      // Apply the new style to all of the layers the error exists on
      for (const node of nodeArray) {
        const layer = figma.getNodeById(node);

        if ("strokeStyleId" in layer) {
          (layer as any).strokeStyleId = newStrokeStyle.id;
        }
      }

      figma.notify(
        `Stroke style created and applied to ${nodeArray.length} layers`
      );
    }
  }

  function createEffectStyleFromNode(node, nodeArray, title) {
    // Check if the node has at least one effect
    if (node.effects && node.effects.length > 0) {
      // Get the effects of the node
      const effects = node.effects;

      let effectType = node.effects[0].type;
      if (effectType === "DROP_SHADOW") {
        effectType = "Drop Shadow";
      } else if (effectType === "INNER_SHADOW") {
        effectType = "Inner Shadow";
      } else if (effectType === "LAYER_BLUR") {
        effectType = "Layer Blur";
      } else {
        effectType = "Background Blur";
      }

      const effectRadius = node.effects[0].radius;
      const roundedRadius = roundToDecimalPlaces(effectRadius, 1);

      // Create a new effect style based on the effect properties of the node
      const newEffectStyle = figma.createEffectStyle();

      if (title !== "") {
        newEffectStyle.name = title;
      } else {
        newEffectStyle.name = `${effectType} - Radius: ${roundedRadius}`;
      }

      newEffectStyle.effects = effects;

      // Apply the new style to all of the layers the error exists on
      for (const node of nodeArray) {
        const layer = figma.getNodeById(node);

        if ("effectStyleId" in layer) {
          (layer as any).effectStyleId = newEffectStyle.id;
        }
      }

      // Notify the user that the effect style has been created and applied
      figma.notify(
        `Effect style created and applied to ${nodeArray.length} layers`
      );
    }
  }

  // Utility for creating new text styles from the select menu
  async function createTextStyleFromNode(node, nodeArray, title) {
    if (node.type === "TEXT") {
      // // Load the font used in the text node
      // await figma.loadFontAsync(node.fontName);

      try {
        await figma.loadFontAsync(node.fontName);
      } catch (error) {
        figma.notify(
          `Couldn't create a style because the following font isn't available: ${node.fontName.family}`
        );
        return;
      }

      // Get the properties of the text node
      const textStyle = {
        fontFamily: node.fontName.family,
        fontStyle: node.fontName.style,
        fontSize: node.fontSize,
        letterSpacing: node.letterSpacing,
        lineHeight: node.lineHeight,
        paragraphIndent: node.paragraphIndent,
        paragraphSpacing: node.paragraphSpacing,
        textCase: node.textCase,
        textDecoration: node.textDecoration
      };

      // Create a new text style based on the properties of the text node
      const newTextStyle = figma.createTextStyle();

      if (title !== "") {
        newTextStyle.name = title;
      } else {
        newTextStyle.name = `${textStyle.fontFamily} ${textStyle.fontStyle}`;
      }

      newTextStyle.fontName = {
        family: textStyle.fontFamily,
        style: textStyle.fontStyle
      };
      newTextStyle.fontSize = textStyle.fontSize;
      newTextStyle.letterSpacing = textStyle.letterSpacing;
      newTextStyle.lineHeight = textStyle.lineHeight;
      newTextStyle.paragraphIndent = textStyle.paragraphIndent;
      newTextStyle.paragraphSpacing = textStyle.paragraphSpacing;
      newTextStyle.textCase = textStyle.textCase;
      newTextStyle.textDecoration = textStyle.textDecoration;

      // Apply the new style to all of the layers the error exists on
      for (const textNode of nodeArray) {
        const layer = figma.getNodeById(textNode);

        if (layer.type === "TEXT") {
          layer.textStyleId = newTextStyle.id;
        }
      }

      figma.notify(
        `Text style created and applied to ${nodeArray.length} layers`
      );
    }
  }

  if (msg.type === "create-style") {
    // Grab a node to use so we have properties to create a style
    const node = figma.getNodeById(msg.error.nodes[0]);

    if (msg.error.type === "text") {
      createTextStyleFromNode(node, msg.error.nodes, msg.title);
    } else if (msg.error.type === "fill") {
      createPaintStyleFromNode(node, msg.error.nodes, msg.title);
    } else if (msg.error.type === "effects") {
      createEffectStyleFromNode(node, msg.error.nodes, msg.title);
    } else if (msg.error.type === "stroke") {
      createStrokeStyleFromNode(node, msg.error.nodes, msg.title);
    }
  }

  // Serialize nodes to pass back to the UI.
  function serializeNodes(nodes) {
    let serializedNodes = JSON.stringify(nodes, [
      "name",
      "type",
      "children",
      "id"
    ]);

    return serializedNodes;
  }

  function lint(nodes, libraries, lockedParentNode = false) {
    let errorArray = [];

    // Use a for loop instead of forEach
    for (const node of nodes) {
      // Determine if the layer or its parent is locked.
      const isLayerLocked = lockedParentNode || node.locked;
      const nodeChildren = node.children;

      // Create a new object.
      const newObject = {
        id: node.id,
        errors: isLayerLocked ? [] : determineType(node, libraries),
        children: []
      };

      // Check if the node has children.
      if (nodeChildren) {
        // Recursively run this function to flatten out children and grandchildren nodes.
        newObject.children = node.children.map(childNode => childNode.id);
        errorArray.push(...lint(node.children, libraries, isLayerLocked));
      }

      errorArray.push(newObject);
    }

    return errorArray;
  }

  function delay(time) {
    return new Promise(resolve => setTimeout(resolve, time));
  }

  // Counter to keep track of the total number of processed nodes
  let nodeCounter = 0;

  async function* lintAsync(nodes, libraries, lockedParentNode = false) {
    let errorArray = [];

    for (const node of nodes) {
      // Determine if the layer or its parent is locked.
      const isLayerLocked = lockedParentNode || node.locked;

      // Create a new object.
      const newObject = {
        id: node.id,
        errors: isLayerLocked ? [] : determineType(node, libraries),
        children: []
      };

      // Check if the node has children.
      if (node.children) {
        // Recursively run this function to flatten out children and grandchildren nodes.
        newObject.children = node.children.map(childNode => childNode.id);
        for await (const result of lintAsync(
          node.children,
          libraries,
          isLayerLocked
        )) {
          errorArray.push(...result);
        }
      }

      errorArray.push(newObject);

      // Increment the node counter, this is our number of layers total.
      nodeCounter++;
      // console.log(nodeCounter);

      // Yield the result after processing a certain number of nodes
      if (nodeCounter % 1000 === 0) {
        yield errorArray;
        errorArray = [];
        await delay(5);
      }
    }

    // Yield any remaining results
    if (errorArray.length > 0) {
      yield errorArray;
    }
  }

  if (msg.type === "step-3") {
    // Use an async function to handle the asynchronous generator
    async function processLint() {
      const finalResult = [];

      for await (const result of lintAsync(originalNodeTree, msg.libraries)) {
        finalResult.push(...result);
      }

      // Pass the final result back to the UI to be displayed.
      figma.ui.postMessage({
        type: "step-3-complete",
        errors: finalResult,
        message: serializeNodes(originalNodeTree)
      });
    }

    // Start the lint process
    figma.notify(`Figma Lint is running and automatically detect changes`, {
      timeout: 1500
    });

    processLint();
  }

  // Import local styles to use as recommendations
  // This function doesn't save the styles, that's "save-library"
  if (msg.type === "find-local-styles") {
    (async function() {
      const paintStylesData = await getLocalPaintStyles();
      const textStylesData = await getLocalTextStyles();
      const effectStylesData = await getLocalEffectStyles();
      const fileName = figma.root.name;
      const totalStyles =
        effectStylesData.length +
        textStylesData.length +
        paintStylesData.length;

      const localStyles = {
        name: fileName,
        effects: effectStylesData,
        fills: paintStylesData,
        text: textStylesData,
        styles: totalStyles
      };

      // Send the updated libraries array to the UI layer
      figma.ui.postMessage({
        type: "local-styles-imported",
        message: localStyles
      });
    })();
  }

  // Saves local styles as a library to use in every file.
  if (msg.type === "save-library") {
    (async function() {
      const paintStylesData = await getLocalPaintStyles();
      const textStylesData = await getLocalTextStyles();
      const effectStylesData = await getLocalEffectStyles();
      const fileName = figma.root.name;
      const totalStyles =
        effectStylesData.length +
        textStylesData.length +
        paintStylesData.length;
      const key = "libraryKey";

      const library = {
        name: fileName,
        effects: effectStylesData,
        fills: paintStylesData,
        text: textStylesData,
        styles: totalStyles
      };

      // Fetch the stored libraries from client storage
      const storedLibraries = (await figma.clientStorage.getAsync(key)) || [];

      // Check if a library with the same name already exists in the libraries array
      const existingLibraryIndex = storedLibraries.findIndex(
        storedLibrary => storedLibrary.name === library.name
      );

      if (existingLibraryIndex !== -1) {
        // If the library exists, update the existing library
        storedLibraries[existingLibraryIndex] = library;
      } else {
        // If the library doesn't exist, add it to the libraries array
        storedLibraries.push(library);
      }

      // Save the updated libraries array to client storage
      await figma.clientStorage.setAsync(key, storedLibraries);

      // Send the updated libraries array to the UI layer
      figma.ui.postMessage({
        type: "library-imported",
        message: storedLibraries
      });
    })();
  }

  if (msg.type === "remove-library") {
    figma.clientStorage.setAsync("libraryKey", msg.storageArray);
  }

  // Initialize the app
  if (msg.type === "run-app") {
    if (figma.currentPage.selection.length === 0 && msg.selection === "user") {
      figma.notify(`Select some layers, then try running again!`, {
        timeout: 2000
      });

      // If the user hasn't selected anything, show the empty state.
      figma.ui.postMessage({
        type: "show-empty-state"
      });

      return;
    } else {
      let nodes = null;
      let firstNode = [];

      // Determine whether we scan the page for the user,
      // or use their selection
      if (msg.selection === "user") {
        nodes = figma.currentPage.selection;
        firstNode.push(figma.currentPage.selection[0]);
      } else if (msg.selection === "page") {
        nodes = figma.currentPage.children;
        firstNode.push(nodes[0]);
      }

      // Maintain the original tree structure so we can enable
      // refreshing the tree and live updating errors.
      originalNodeTree = nodes;

      // Show the preloader until we're ready to render content.
      figma.ui.postMessage({
        type: "show-preloader"
      });

      // Fetch the ignored errors and libraries from client storage
      const ignoredErrorsPromise = figma.clientStorage.getAsync(documentUUID);
      const librariesPromise = figma.clientStorage.getAsync("libraryKey");

      Promise.all([ignoredErrorsPromise, librariesPromise]).then(
        async ([ignoredErrors, libraries]) => {
          if (ignoredErrors && ignoredErrors.length) {
            figma.ui.postMessage({
              type: "fetched storage",
              storage: ignoredErrors
            });
          }

          if (libraries && libraries.length) {
            figma.ui.postMessage({
              type: "library-imported-from-storage",
              message: libraries
            });
          }

          async function findRemoteStyles() {
            const currentPage = figma.currentPage;

            const nodes = currentPage
              .findAllWithCriteria({
                types: [
                  "TEXT",
                  "FRAME",
                  "COMPONENT",
                  "RECTANGLE",
                  "ELLIPSE",
                  "INSTANCE",
                  "VECTOR",
                  "LINE"
                ]
              })
              .filter(node => {
                // Check for remote styles
                return (
                  node.fillStyleId ||
                  node.strokeStyleId ||
                  (node.type === "TEXT" && node.textStyleId) ||
                  node.effectStyleId
                );
              });

            for (const node of nodes) {
              if (node.fillStyleId) {
                const styleId = node.fillStyleId;

                if (typeof styleId !== "symbol") {
                  // Check if the style with the given styleId already exists in the usedRemoteStyles.fills array
                  const existingStyle = usedRemoteStyles.fills.find(
                    style => style.id === styleId
                  );

                  if (existingStyle) {
                    // If the style exists, update the count and consumers properties
                    existingStyle.count += 1;
                    existingStyle.consumers.push(node);
                  } else {
                    // If the style does not exist, create a new style object and push it to the usedRemoteStyles.fills array
                    const style = figma.getStyleById(styleId);

                    // Prevents against broken image fills.
                    if (style === null) {
                      return;
                    }

                    let currentFill = determineFill(node.fills);
                    let nodeFillType = node.fills[0].type;
                    let cssSyntax = null;

                    if (nodeFillType === "SOLID") {
                      cssSyntax = currentFill;
                    } else if (
                      nodeFillType !== "SOLID" &&
                      nodeFillType !== "VIDEO" &&
                      nodeFillType !== "IMAGE"
                    ) {
                      cssSyntax = gradientToCSS(node.fills[0]);
                    }

                    usedRemoteStyles.fills.push({
                      id: node.fillStyleId,
                      type: "fill",
                      paint: (style as any).paints[0],
                      name: style.name,
                      count: 1,
                      consumers: [node],
                      fillColor: cssSyntax
                    });
                  }
                }
              }

              if (node.strokeStyleId) {
                const styleId = node.strokeStyleId;
                if (typeof styleId !== "symbol") {
                  // Check if the stroke style with the given styleId already exists in the usedRemoteStyles.strokes array
                  const existingStyle = usedRemoteStyles.strokes.find(
                    style => style.id === styleId
                  );

                  if (existingStyle) {
                    // If the stroke style exists, update the count and consumers properties
                    existingStyle.count += 1;
                    existingStyle.consumers.push(node);
                  } else {
                    // If the stroke style does not exist, create a new style object and push it to the usedRemoteStyles.strokes array
                    const style = figma.getStyleById(styleId);

                    let nodeFillType = (style as any).paints[0].type;
                    let cssSyntax = null;

                    if (nodeFillType === "SOLID") {
                      cssSyntax = determineFill((style as any).paints);
                    } else if (
                      nodeFillType !== "IMAGE" &&
                      nodeFillType !== "VIDEO"
                    ) {
                      cssSyntax = gradientToCSS(node.strokes[0]);
                    }

                    usedRemoteStyles.strokes.push({
                      id: node.strokeStyleId,
                      type: "stroke",
                      paint: (style as any).paints[0],
                      name: style.name,
                      count: 1,
                      consumers: [node],
                      fillColor: cssSyntax
                    });
                  }
                }
              }

              if (node.type === "TEXT" && node.textStyleId) {
                const styleId = node.textStyleId;
                if (typeof styleId !== "symbol") {
                  // Check if the text style with the given styleId already exists in the usedRemoteStyles.text array
                  const existingStyle = usedRemoteStyles.text.find(
                    style => style.id === styleId
                  );

                  if (existingStyle) {
                    // If the text style exists, update the count and consumers properties
                    existingStyle.count += 1;
                    existingStyle.consumers.push(node);
                  } else {
                    // If the text style does not exist, create a new style object and push it to the usedRemoteStyles.text array
                    const style = figma.getStyleById(styleId);

                    usedRemoteStyles.text.push({
                      id: node.textStyleId,
                      type: "text",
                      name: style.name,
                      description: style.description,
                      key: style.key,
                      count: 1,
                      consumers: [node],
                      style: {
                        fontStyle: (style as any).fontName.style,
                        fontSize: (style as any).fontSize,
                        textDecoration: (style as any).textDecoration,
                        letterSpacing: (style as any).letterSpacing,
                        lineHeight: (style as any).lineHeight,
                        paragraphIndent: (style as any).paragraphIndent,
                        paragraphSpacing: (style as any).paragraphSpacing,
                        fontFamily: (style as any).fontName.family,
                        textAlignHorizontal: (style as any).textAlignHorizontal,
                        textAlignVertical: (style as any).textAlignVertical,
                        textAutoResize: (style as any).textAutoResize,
                        textCase: (style as any).textCase
                      }
                    });
                  }
                }
              }

              if (node.effectStyleId) {
                const styleId = node.effectStyleId;
                if (typeof styleId !== "symbol") {
                  // Check if the effect style with the given styleId already exists in the usedRemoteStyles.effects array
                  const existingStyle = usedRemoteStyles.effects.find(
                    style => style.id === styleId
                  );

                  if (existingStyle) {
                    // If the effect style exists, update the count and consumers properties
                    existingStyle.count += 1;
                    existingStyle.consumers.push(node);
                  } else {
                    // If the effect style does not exist, create a new style object and push it to the usedRemoteStyles.effects array
                    const style = figma.getStyleById(styleId);

                    usedRemoteStyles.effects.push({
                      id: node.effectStyleId,
                      type: "effect",
                      effects: (style as any).effects,
                      name: style.name,
                      count: 1,
                      consumers: [node]
                    });
                  }
                }
              }
            }

            // console.log("Remote styles:", usedRemoteStyles);
          }

          await findRemoteStyles();

          const groupConsumersByType = consumers => {
            const groupedConsumers = {};

            consumers.forEach(consumer => {
              let nodeType = consumer.type;
              let nodeId = consumer.id;

              if (!groupedConsumers[nodeType]) {
                groupedConsumers[nodeType] = [];
              }

              groupedConsumers[nodeType].push(nodeId);
            });

            return groupedConsumers;
          };

          // Function to apply groupConsumersByType to the global styles library
          const applyGroupingToLibrary = globalStylesLibrary => {
            return Object.fromEntries(
              Object.entries(globalStylesLibrary).map(([key, value]) => {
                // Check if the value is an array (i.e., styles)
                if (Array.isArray(value)) {
                  // Apply the groupConsumersByType function to the styles
                  const stylesWithGroupedConsumers = value.map(style => {
                    const groupedConsumers = groupConsumersByType(
                      style.consumers
                    );
                    return { ...style, groupedConsumers };
                  });
                  return [key, stylesWithGroupedConsumers];
                } else {
                  // For non-array properties, copy the original value
                  return [key, value];
                }
              })
            );
          };

          // Organize the array alphabtically
          usedRemoteStyles.fills.sort((a, b) => a.name.localeCompare(b.name));
          usedRemoteStyles.text.sort((a, b) => a.name.localeCompare(b.name));
          usedRemoteStyles.strokes.sort((a, b) => a.name.localeCompare(b.name));
          usedRemoteStyles.effects.sort((a, b) => a.name.localeCompare(b.name));

          const libraryWithGroupedConsumers = applyGroupingToLibrary(
            usedRemoteStyles
          );

          figma.ui.postMessage({
            type: "remote-styles-imported",
            message: libraryWithGroupedConsumers
          });

          const updateLocalStylesLibrary = async () => {
            const paintStylesData = await getLocalPaintStyles();
            const textStylesData = await getLocalTextStyles();
            const effectStylesData = await getLocalEffectStyles();
            const totalStyles =
              effectStylesData.length +
              textStylesData.length +
              paintStylesData.length;

            const localStyles = {
              name: "Local Styles",
              effects: effectStylesData,
              fills: paintStylesData,
              text: textStylesData,
              styles: totalStyles
            };

            // Update the global variable
            localStylesLibrary = localStyles;

            // Send the updated libraries array to the UI layer
            figma.ui.postMessage({
              type: "local-styles-imported",
              message: localStyles
            });
          };

          // Wait for the localStylesLibrary to be updated
          await updateLocalStylesLibrary();

          // Find all the variables in the page.
          async function findVariables() {
            const currentPage = figma.currentPage;

            const nodes = currentPage
              .findAllWithCriteria({
                types: [
                  "TEXT",
                  "BOOLEAN_OPERATION",
                  "FRAME",
                  "COMPONENT",
                  "COMPONENT_SET",
                  "GROUP",
                  "SECTION",
                  "STAR",
                  "RECTANGLE",
                  "POLYGON",
                  "ELLIPSE",
                  "INSTANCE",
                  "VECTOR",
                  "LINE"
                ]
              })
              .filter(node => {
                return node.boundVariables;
              });

            const isNotEmpty = obj => {
              return Object.keys(obj).length !== 0;
            };

            // Check each node for variables
            for (const node of nodes) {
              // Check to see if the node has any variables being used.
              if (isNotEmpty(node.boundVariables)) {
                // console.log(node.boundVariables);

                const boundVariables = node.boundVariables;

                // Loop through all the variables on this node.
                for (const key of Object.keys(boundVariables)) {
                  const variableObject = boundVariables[key];
                  let variableId;
                  let isFill = false;

                  // Some boundVariable objects have slightly different syntax
                  // depending on how they're used, so the variable id may deeper
                  // in the object, so we check for that here.

                  if (key === "fills") {
                    // Use the first fill since variables are only one fill in length.
                    variableId = variableObject[0].id;
                    isFill = true;
                  } else if (key === "componentProperties") {
                    // We may need a loop if components can have multiple properties
                    variableId = variableObject["Has Items"].id;
                  } else {
                    // All other variable types
                    variableId = variableObject.id;
                  }

                  // Check if a variable already exists in the variablesInUse array
                  const existingVariable = variablesInUse.variables.find(
                    variable => variable.id === variableId
                  );

                  if (existingVariable) {
                    // If the variable exists, update the count and consumers properties
                    existingVariable.count += 1;
                    existingVariable.consumers.push(node);
                  } else {
                    try {
                      // If the variable does not exist, create a new variable object and push it to the variablesInUse fills array
                      const variable = await getCachedVariable(variableId);

                      // console.log(variable);

                      if (variable === null) {
                        continue;
                      }

                      const keys = Object.keys(variable.valuesByMode);
                      const firstKey = keys[0];
                      let typeLabel;

                      if (variable.resolvedType === "FLOAT") {
                        typeLabel = "number";
                      } else if (variable.resolvedType === "BOOLEAN") {
                        typeLabel = "boolean";
                      } else if (variable.resolvedType === "STRING") {
                        typeLabel = "string";
                      } else if (variable.resolvedType === "COLOR") {
                        typeLabel = "color";
                      }

                      if (isFill === true) {
                        if (typeof (node as any).fills === "symbol") {
                          continue;
                        }
                        let currentFill = determineFill((node as any).fills);
                        let nodeFillType = (node as any).fills[0].type;
                        let cssSyntax = null;

                        if (nodeFillType === "SOLID") {
                          cssSyntax = currentFill;
                        } else if (
                          nodeFillType !== "SOLID" &&
                          nodeFillType !== "VIDEO" &&
                          nodeFillType !== "IMAGE"
                        ) {
                          cssSyntax = gradientToCSS((node as any).fills[0]);
                        }

                        const capitalizedHexValue = currentFill
                          .toUpperCase()
                          .replace("#", "");

                        variablesInUse.variables.push({
                          id: variableId,
                          resolvedType: variable.resolvedType,
                          type: typeLabel,
                          name: variable.name,
                          description: variable.description,
                          key: variable.key,
                          count: 1,
                          collectionId: variable.variableCollectionId,
                          valuesByMode: variable.valuesByMode,
                          consumers: [node],
                          value: capitalizedHexValue,
                          cssSyntax: cssSyntax
                        });
                      } else {
                        let formattedValue;

                        if (variable.valuesByMode[firstKey] === true) {
                          formattedValue = "True";
                        } else if (variable.valuesByMode[firstKey] === false) {
                          formattedValue = "False";
                        } else {
                          formattedValue = variable.valuesByMode[firstKey];
                        }

                        variablesInUse.variables.push({
                          id: variableId,
                          resolvedType: variable.resolvedType,
                          type: typeLabel,
                          name: variable.name,
                          description: variable.description,
                          key: variable.key,
                          count: 1,
                          collectionId: variable.variableCollectionId,
                          valuesByMode: variable.valuesByMode,
                          consumers: [node],
                          value: formattedValue,
                          cssSyntax: null
                        });
                      }
                    } catch (err) {
                      continue;
                    }
                  }
                }
              }
            }
          }

          findVariables().then(() => {
            const groupConsumersByType = consumers => {
              const groupedConsumers = {};

              consumers.forEach(consumer => {
                let nodeType = consumer.type;
                let nodeId = consumer.id;

                if (!groupedConsumers[nodeType]) {
                  groupedConsumers[nodeType] = [];
                }

                groupedConsumers[nodeType].push(nodeId);
              });

              return groupedConsumers;
            };

            // Function to apply groupConsumersByType to the global variable library
            const applyGroupingToLibrary = variablesLibrary => {
              return Object.fromEntries(
                Object.entries(variablesLibrary).map(([key, value]) => {
                  // Check if the value is an array
                  if (Array.isArray(value)) {
                    // Apply the groupConsumersByType function to the variables
                    const variablesWithGroupedConsumers = value.map(
                      variable => {
                        const groupedConsumers = groupConsumersByType(
                          variable.consumers
                        );
                        return { ...variable, groupedConsumers };
                      }
                    );
                    return [key, variablesWithGroupedConsumers];
                  } else {
                    // For non-array properties, copy the original value
                    return [key, value];
                  }
                })
              );
            };

            // Organize the array alphabtically
            variablesInUse.variables.sort((a, b) =>
              a.name.localeCompare(b.name)
            );
            colorVariables = variablesInUse.variables.filter(
              variable => variable.type === "color"
            );
            // const numberVariables = variablesInUse.variables.filter(
            //   variable => variable.type === "number"
            // );

            variablesWithGroupedConsumers = applyGroupingToLibrary(
              variablesInUse
            );

            // Let the UI know we're done and send the
            // variables back to be displayed.
            // figma.ui.postMessage({
            //   type: "variables-imported",
            //   message: variablesWithGroupedConsumers
            // });
            // console.log(variablesWithGroupedConsumers);
          });

          // Now that libraries are available, call lint with libraries and localStylesLibrary, then send the message
          figma.ui.postMessage({
            type: "step-1",
            message: serializeNodes(nodes),
            errors: lint(firstNode, libraries)
          });
        }
      );

      figma.clientStorage.getAsync("storedActivePage").then(result => {
        if (result.length) {
          figma.ui.postMessage({
            type: "fetched active page",
            storage: result
          });
        }
      });

      figma.clientStorage.getAsync("storedRadiusValues").then(result => {
        if (result.length) {
          borderRadiusArray = JSON.parse(result);
          borderRadiusArray = borderRadiusArray.sort((a, b) => a - b);

          figma.ui.postMessage({
            type: "fetched border radius",
            storage: result
          });
        }
      });
    }
  }

  function determineType(node, libraries) {
    switch (node.type) {
      case "SLICE":
      case "GROUP": {
        // Groups styles apply to their children so we can skip this node type.
        let errors = [];
        return errors;
      }
      case "BOOLEAN_OPERATION":
      case "VECTOR": {
        return lintVectorRules(node, libraries);
      }
      case "POLYGON":
      case "STAR":
      case "ELLIPSE": {
        return lintShapeRules(node, libraries);
      }
      case "FRAME": {
        return lintFrameRules(node, libraries);
      }
      case "SECTION": {
        return lintSectionRules(node, libraries);
      }
      case "INSTANCE":
      case "RECTANGLE": {
        return lintRectangleRules(node, libraries);
      }
      case "COMPONENT": {
        return lintComponentRules(node, libraries);
      }
      case "COMPONENT_SET": {
        // Component Set is the frame that wraps a set of variants
        // the variants within the set are still linted as components (lintComponentRules)
        // this type is generally only present where the variant is defined so it
        // doesn't need as many linting requirements.
        return lintVariantWrapperRules(node, libraries);
      }
      case "TEXT": {
        return lintTextRules(node, libraries);
      }
      case "LINE": {
        return lintLineRules(node, libraries);
      }
      default: {
        // Do nothing
      }
    }
  }

  function lintComponentRules(node, libraries) {
    let errors = [];

    // Example of how we can make a custom rule specifically for components
    // if (node.remote === false) {
    //   errors.push(
    //     createErrorObject(node, "component", "Component isn't from library")
    //   );
    // }

    newCheckFills(
      node,
      errors,
      libraries,
      localStylesLibrary,
      usedRemoteStyles,
      colorVariables
    );
    checkRadius(node, errors, borderRadiusArray);
    newCheckEffects(
      node,
      errors,
      libraries,
      localStylesLibrary,
      usedRemoteStyles
    );
    newCheckStrokes(
      node,
      errors,
      libraries,
      localStylesLibrary,
      usedRemoteStyles
    );

    return errors;
  }

  function lintVariantWrapperRules(node, libraries) {
    let errors = [];

    // checkFills(node, errors);
    newCheckFills(
      node,
      errors,
      libraries,
      localStylesLibrary,
      usedRemoteStyles,
      colorVariables
    );

    return errors;
  }

  function lintLineRules(node, libraries) {
    let errors = [];

    newCheckStrokes(
      node,
      errors,
      libraries,
      localStylesLibrary,
      usedRemoteStyles
    );
    newCheckEffects(
      node,
      errors,
      libraries,
      localStylesLibrary,
      usedRemoteStyles
    );

    return errors;
  }

  function lintFrameRules(node, libraries) {
    let errors = [];

    // checkFills(node, errors);
    newCheckFills(
      node,
      errors,
      libraries,
      localStylesLibrary,
      usedRemoteStyles,
      colorVariables
    );
    newCheckStrokes(
      node,
      errors,
      libraries,
      localStylesLibrary,
      usedRemoteStyles
    );
    checkRadius(node, errors, borderRadiusArray);
    newCheckEffects(
      node,
      errors,
      libraries,
      localStylesLibrary,
      usedRemoteStyles
    );

    return errors;
  }

  function lintSectionRules(node, libraries) {
    let errors = [];

    newCheckFills(
      node,
      errors,
      libraries,
      localStylesLibrary,
      usedRemoteStyles,
      colorVariables
    );
    // For some reason section strokes aren't accessible via the API yet.
    // checkStrokes(node, errors);
    checkRadius(node, errors, borderRadiusArray);

    return errors;
  }

  function lintTextRules(node, libraries) {
    let errors = [];

    checkType(node, errors, libraries, localStylesLibrary, usedRemoteStyles);
    newCheckFills(
      node,
      errors,
      libraries,
      localStylesLibrary,
      usedRemoteStyles,
      colorVariables
    );

    newCheckEffects(
      node,
      errors,
      libraries,
      localStylesLibrary,
      usedRemoteStyles
    );
    newCheckStrokes(
      node,
      errors,
      libraries,
      localStylesLibrary,
      usedRemoteStyles
    );

    return errors;
  }

  function lintRectangleRules(node, libraries) {
    let errors = [];

    newCheckFills(
      node,
      errors,
      libraries,
      localStylesLibrary,
      usedRemoteStyles,
      colorVariables
    );
    checkRadius(node, errors, borderRadiusArray);
    newCheckStrokes(
      node,
      errors,
      libraries,
      localStylesLibrary,
      usedRemoteStyles
    );
    newCheckEffects(
      node,
      errors,
      libraries,
      localStylesLibrary,
      usedRemoteStyles
    );

    return errors;
  }

  function lintVectorRules(node, libraries) {
    let errors = [];

    // This can be enabled by the user in settings.
    if (lintVectors === true) {
      newCheckFills(
        node,
        errors,
        libraries,
        localStylesLibrary,
        usedRemoteStyles,
        variablesWithGroupedConsumers
      );
      newCheckStrokes(
        node,
        errors,
        libraries,
        localStylesLibrary,
        usedRemoteStyles
      );
      newCheckEffects(
        node,
        errors,
        libraries,
        localStylesLibrary,
        usedRemoteStyles
      );
    }

    return errors;
  }

  function lintShapeRules(node, libraries) {
    let errors = [];

    newCheckFills(
      node,
      errors,
      libraries,
      localStylesLibrary,
      usedRemoteStyles,
      colorVariables
    );
    newCheckStrokes(
      node,
      errors,
      libraries,
      localStylesLibrary,
      usedRemoteStyles
    );
    newCheckEffects(
      node,
      errors,
      libraries,
      localStylesLibrary,
      usedRemoteStyles
    );

    return errors;
  }
};
