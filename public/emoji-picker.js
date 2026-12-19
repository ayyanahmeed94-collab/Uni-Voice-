(() => {
  const fieldSelector = "[data-emoji-picker]";
  const groups = [
    {
      label: "Faces",
      emojis: [
        ["😀", "Grinning face"],
        ["😄", "Smiling face"],
        ["😂", "Laughing face"],
        ["😢", "Crying face"],
        ["😊", "Smiling eyes"],
        ["😍", "Heart eyes"],
        ["😎", "Cool face"],
        ["🤔", "Thinking face"],
      ],
    },
    {
      label: "Reactions",
      emojis: [
        ["👍", "Thumbs up"],
        ["👏", "Clapping hands"],
        ["🙌", "Raised hands"],
        ["🙏", "Thank you"],
        ["💯", "One hundred"],
        ["✨", "Sparkles"],
        ["🎉", "Party popper"],
        ["❤️", "Red heart"],
      ],
    },
    {
      label: "Campus",
      emojis: [
        ["📚", "Books"],
        ["🎓", "Graduation cap"],
        ["☕", "Coffee"],
        ["🌿", "Leaf"],
        ["📝", "Memo"],
        ["🧠", "Brain"],
        ["🌟", "Glowing star"],
        ["💚", "Green heart"],
      ],
    },
  ];
  let pickerCount = 0;

  function closePicker(picker) {
    const field = picker.closest(".emoji-field");
    const toggle = field.querySelector(".emoji-toggle");
    picker.hidden = true;
    picker.style.left = "";
    picker.style.right = "";
    field.classList.remove("opens-up");
    toggle.setAttribute("aria-expanded", "false");
  }

  function positionPicker(picker) {
    const host = picker.closest(".emoji-field");
    const hostRect = host.getBoundingClientRect();
    const pickerWidth = picker.getBoundingClientRect().width;
    const maxLeft = Math.max(8, window.innerWidth - pickerWidth - 8);
    const left = Math.max(
      8,
      Math.min(hostRect.right - pickerWidth, maxLeft),
    );
    picker.style.left = `${left - hostRect.left}px`;
    picker.style.right = "auto";
  }

  function closeOtherPickers(except) {
    document
      .querySelectorAll(".emoji-picker:not([hidden])")
      .forEach((picker) => {
        if (picker !== except) closePicker(picker);
      });
  }

  function makePicker(field, host) {
    const picker = document.createElement("div");
    picker.className = "emoji-picker";
    picker.id = `emoji-picker-${++pickerCount}`;
    picker.hidden = true;
    picker.setAttribute("role", "group");
    picker.setAttribute("aria-label", "Choose an emoji");

    for (const group of groups) {
      const section = document.createElement("section");
      section.className = "emoji-group";

      const heading = document.createElement("span");
      heading.className = "emoji-group-label";
      heading.textContent = group.label;
      section.append(heading);

      const grid = document.createElement("div");
      grid.className = "emoji-grid";
      for (const [emoji, label] of group.emojis) {
        const choice = document.createElement("button");
        choice.type = "button";
        choice.className = "emoji-option";
        choice.textContent = emoji;
        choice.title = label;
        choice.setAttribute("aria-label", `Insert ${label}`);
        choice.dataset.emojiValue = emoji;
        grid.append(choice);
      }
      section.append(grid);
      picker.append(section);
    }

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "emoji-toggle";
    toggle.textContent = "😊";
    toggle.title = "Insert emoji";
    toggle.setAttribute("aria-label", "Open emoji picker");
    toggle.setAttribute("aria-haspopup", "true");
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-controls", picker.id);

    const feedback = document.createElement("span");
    feedback.className = "emoji-feedback";
    feedback.setAttribute("role", "status");
    feedback.setAttribute("aria-live", "polite");

    field.dataset.emojiPickerReady = "true";
    host.append(toggle, picker, feedback);
    field.addEventListener("input", () => {
      feedback.textContent = "";
    });
  }

  function mount(field) {
    if (field.dataset.emojiPickerReady || !field.parentElement) return;

    const label = field.closest("label");
    const host = document.createElement("div");
    host.className = `emoji-field${label ? " emoji-field-labeled" : ""}`;

    if (label) {
      label.parentElement.insertBefore(host, label);
      host.append(label);
    } else {
      field.parentElement.insertBefore(host, field);
      host.append(field);
    }

    makePicker(field, host);
  }

  function scan(root) {
    if (root.nodeType === Node.ELEMENT_NODE && root.matches(fieldSelector)) {
      mount(root);
    }
    if (typeof root.querySelectorAll === "function") {
      root.querySelectorAll(fieldSelector).forEach(mount);
    }
  }

  function insertEmoji(field, emoji, feedback) {
    const start = field.selectionStart ?? field.value.length;
    const end = field.selectionEnd ?? start;
    const nextValue =
      field.value.slice(0, start) + emoji + field.value.slice(end);

    if (field.maxLength >= 0 && nextValue.length > field.maxLength) {
      feedback.textContent = "This field has reached its character limit.";
      field.focus();
      return;
    }

    field.setRangeText(emoji, start, end, "end");
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.focus();
  }

  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;

    const toggle = event.target.closest(".emoji-toggle");
    if (toggle) {
      const host = toggle.closest(".emoji-field");
      const picker = host.querySelector(".emoji-picker");
      const opening = picker.hidden;
      closeOtherPickers(picker);
      if (opening) {
        const fixedActions = [
          ...document.querySelectorAll(".post-submit-bar, .tabs:not(:empty)"),
        ].filter((element) => getComputedStyle(element).display !== "none");
        const lowerBoundary = Math.min(
          window.innerHeight,
          ...fixedActions.map((element) => element.getBoundingClientRect().top),
        );
        const spaceBelow = lowerBoundary - host.getBoundingClientRect().bottom;
        host.classList.toggle("opens-up", spaceBelow < 250);
        picker.hidden = false;
        positionPicker(picker);
      } else {
        closePicker(picker);
      }
      toggle.setAttribute("aria-expanded", String(opening));
      return;
    }

    const choice = event.target.closest(".emoji-option");
    if (choice) {
      const picker = choice.closest(".emoji-picker");
      const host = picker.closest(".emoji-field");
      insertEmoji(
        host.querySelector(fieldSelector),
        choice.dataset.emojiValue,
        host.querySelector(".emoji-feedback"),
      );
      closePicker(picker);
      host.querySelector(fieldSelector).focus();
      return;
    }

    const openPicker = document.querySelector(".emoji-picker:not([hidden])");
    if (
      openPicker &&
      !openPicker.closest(".emoji-field").contains(event.target)
    ) {
      closeOtherPickers(null);
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const picker = document.querySelector(".emoji-picker:not([hidden])");
    if (!picker) return;
    const toggle = picker
      .closest(".emoji-field")
      .querySelector(".emoji-toggle");
    closePicker(picker);
    toggle.focus();
  });

  window.addEventListener("resize", () => {
    document
      .querySelectorAll(".emoji-picker:not([hidden])")
      .forEach(positionPicker);
  });

  const observer = new MutationObserver((records) => {
    records.forEach((record) => {
      record.addedNodes.forEach((node) => {
        if (node.nodeType === Node.ELEMENT_NODE) scan(node);
      });
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });
  scan(document.body);
})();
