import { useEffect, useId, useMemo, useRef, useState } from "react";

export default function CategoryDropdown({
  value = "",
  onChange,
  options = [],
  placeholder = "Select category",
  allOptionLabel = "",
  allowCustom = false,
  variant = "form",
  required = false,
  id,
  name,
  ariaLabel = "Category",
}) {
  const generatedId = useId();
  const triggerId = id || `grovia-category-${generatedId}`;
  const listboxId = `${triggerId}-listbox`;

  const containerRef = useRef(null);
  const customInputRef = useRef(null);

  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [customMode, setCustomMode] = useState(false);
  const [customValue, setCustomValue] = useState("");

  // Deduplicate and preserve existing category values; keep current value selectable if not in options
  const items = useMemo(() => {
    const seen = new Set();
    const list = [];

    if (allOptionLabel) {
      list.push({ value: "", label: allOptionLabel });
      seen.add("");
    }

    for (const raw of options) {
      const cat = String(raw || "").trim();
      if (!cat || seen.has(cat)) continue;
      seen.add(cat);
      list.push({ value: cat, label: cat });
    }

    const current = String(value || "").trim();
    if (current && !seen.has(current)) {
      list.push({ value: current, label: current });
    }

    return list;
  }, [options, allOptionLabel, value]);

  const selectedItem = items.find((item) => item.value === value) || null;
  const displayLabel = selectedItem ? selectedItem.label : value || placeholder;
  const isPlaceholder = !selectedItem && !value;

  const closeDropdown = () => {
    setOpen(false);
    setCustomMode(false);
    setCustomValue("");
  };

  const openDropdown = () => {
    const idx = items.findIndex((item) => item.value === value);
    setActiveIndex(idx >= 0 ? idx : 0);
    setOpen(true);
  };

  const toggleDropdown = () => {
    if (open) closeDropdown();
    else openDropdown();
  };

  useEffect(() => {
    if (customMode) {
      customInputRef.current?.focus();
    }
  }, [customMode]);

  useEffect(() => {
    if (!open) return;

    const handleOutsideClick = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        closeDropdown();
      }
    };

    const handleEscape = (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeDropdown();
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("touchstart", handleOutsideClick, { passive: true });
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("touchstart", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  const handleSelect = (nextValue) => {
    onChange?.(nextValue);
    closeDropdown();
  };

  const handleCustomSubmit = () => {
    const trimmed = customValue.trim();
    if (!trimmed) return;
    handleSelect(trimmed);
  };

  const handleTriggerKeyDown = (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        openDropdown();
      } else if (items.length > 0) {
        setActiveIndex((prev) => (prev + 1) % items.length);
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        openDropdown();
      } else if (items.length > 0) {
        setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
      }
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!open) {
        openDropdown();
      } else if (activeIndex >= 0 && items[activeIndex]) {
        handleSelect(items[activeIndex].value);
      }
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      closeDropdown();
    } else if (event.key === "Tab" && open) {
      closeDropdown();
    }
  };

  return (
    <div
      ref={containerRef}
      className={`grovia-select grovia-select--${variant} ${open ? "is-open" : ""}`}
    >
      {name && <input type="hidden" name={name} value={value} required={required} />}

      <button
        id={triggerId}
        type="button"
        className={`grovia-select-trigger ${isPlaceholder ? "is-placeholder" : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-label={ariaLabel}
        onClick={toggleDropdown}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="grovia-select-value">{displayLabel}</span>
        <span className="grovia-select-arrow" aria-hidden="true">
          <svg viewBox="0 0 20 20" fill="none">
            <path
              d="M5.5 7.75L10 12.25L14.5 7.75"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </button>

      <div
        id={listboxId}
        role="listbox"
        aria-labelledby={triggerId}
        aria-hidden={!open}
        className={`grovia-select-menu ${open ? "is-open" : ""}`}
      >
        <div className="grovia-select-options">
          {items.length === 0 ? (
            <div className="grovia-select-empty">No categories available</div>
          ) : (
            items.map((item, index) => {
              const isSelected = item.value === value;
              const isActive = index === activeIndex;
              return (
                <button
                  key={item.value || "__all__"}
                  type="button"
                  role="option"
                  tabIndex={open ? 0 : -1}
                  aria-selected={isSelected}
                  className={`grovia-select-option ${isSelected ? "is-selected" : ""} ${
                    isActive ? "is-active" : ""
                  }`}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => handleSelect(item.value)}
                >
                  <span className="grovia-select-option-label">{item.label}</span>
                  {isSelected && (
                    <span className="grovia-select-check" aria-hidden="true">
                      <svg viewBox="0 0 20 20" fill="none">
                        <path
                          d="M4.75 10.5L8.25 14L15.25 6.5"
                          stroke="currentColor"
                          strokeWidth="2.1"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>

        {allowCustom && (
          <div className="grovia-select-footer">
            {!customMode ? (
              <button
                type="button"
                tabIndex={open ? 0 : -1}
                className="grovia-select-add-btn"
                onClick={() => setCustomMode(true)}
              >
                <span aria-hidden="true">＋</span> Add new category
              </button>
            ) : (
              <div className="grovia-select-custom-row">
                <input
                  ref={customInputRef}
                  type="text"
                  className="grovia-select-custom-input"
                  placeholder="Enter category name..."
                  value={customValue}
                  onChange={(e) => setCustomValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleCustomSubmit();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      e.stopPropagation();
                      setCustomMode(false);
                      setCustomValue("");
                    }
                  }}
                />
                <button
                  type="button"
                  className="grovia-select-custom-apply"
                  disabled={!customValue.trim()}
                  onClick={handleCustomSubmit}
                >
                  Use
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
