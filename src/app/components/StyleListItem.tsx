import React from "react";
import StyleListItemContent from "./StyleListItemContent";
import { motion } from "framer-motion/dist/framer-motion";

// Duplicate component that matches styleContent but has very small differences to work on the styles page.

function ListItem({ style, index }) {
  const [isOpen, setIsOpen] = React.useState(false);

  function handleSelectAll(nodeArray) {
    const arrays = Object.values(nodeArray);

    // Flatten the arrays into a single array using Array.prototype.flat
    const combinedArray = arrays.flat();

    parent.postMessage(
      {
        pluginMessage: {
          type: "select-multiple-layers",
          nodeArray: combinedArray
        }
      },
      "*"
    );
  }

  function handleSelect(nodeArray) {
    parent.postMessage(
      {
        pluginMessage: {
          type: "select-multiple-layers",
          nodeArray: nodeArray
        }
      },
      "*"
    );
  }

  function capitalizeFirstLetter(str) {
    return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
  }

  const listItemClass = `overview-list-item ${isOpen ? "list-item--open" : ""}`;

  // 计算总图层数
  const getTotalConsumerCount = () => {
    let total = 0;
    Object.values(style.groupedConsumers).forEach((nodeIds: any[]) => {
      total += nodeIds.length;
    });
    return total;
  };

  const handleItemClick = e => {
    // 不要在点击图标时触发展开
    if (e.target.closest(".overview-icon")) {
      return;
    }
    setIsOpen(!isOpen);
  };

  return (
    <li
      className={listItemClass}
      key={`style item - ${style.name}-${index}`}
      onClick={handleItemClick}
      style={{ cursor: "pointer" }}
    >
      <div className="overview-content">
        <StyleListItemContent
          style={style}
          type={style.type.toLowerCase()}
          error={style}
        />
        <span className="overview-count">{getTotalConsumerCount()}</span>
        <motion.div
          whileTap={{ backgroundColor: "var(--background-tertiary)" }}
          onClick={e => {
            e.stopPropagation();
            handleSelectAll(style.groupedConsumers);
          }}
          className="overview-icon overview-content-select"
        >
          <img src={require("../assets/select-all.svg")} />
        </motion.div>
        {/* <img
          className="overview-icon overview-content-arrow"
          src={require("../assets/chevron.svg")}
        /> */}
      </div>
      <ul className="consumer-sublist">
        {Object.entries(style.groupedConsumers).map(([nodeType, nodeIds]) => (
          <li
            className="consumer-sublist-item"
            key={`${style.name}-${nodeType}`}
            onClick={e => {
              e.stopPropagation();
              handleSelect(nodeIds);
            }}
          >
            <img
              className="sublist-item-icon"
              src={require(`../assets/${nodeType.toLowerCase()}.svg`)}
            />
            <span className="sublist-item-label">
              <span className="sublist-item-count">
                {(nodeIds as any[]).length}
              </span>{" "}
              {capitalizeFirstLetter(nodeType)} Layers
            </span>
          </li>
        ))}
      </ul>
    </li>
  );
}

export default ListItem;
