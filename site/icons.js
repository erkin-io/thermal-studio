// Icons for labels, drawn for this project on a 24 x 24 grid. No DOM access.
// Each is one path: either a line to stroke 2 wide with round ends and corners, or a shape to fill.
// Two units is 0.5 mm on a 6 mm icon, so lines stay unbroken in black and white; keep gaps as wide.
(() => {
  "use strict";
  const TP = (globalThis.WebThermalPrint ??= {});

  const FILL = true;
  const RING = "M2.5 12a9.5 9.5 0 1 0 19 0a9.5 9.5 0 1 0-19 0";
  const TUB = "M2 6l2.5 14h15L22 6M3 10.5c2-1.6 4-1.6 6 0s4 1.6 6 0 4-1.6 6 0";
  const DRYER = "M3 3h18v18H3zM7 12a5 5 0 1 0 10 0a5 5 0 1 0-10 0";

  // group: [name, label, other words to find it by, path, filled]
  const GROUPS = {
    Home: [
      ["home", "House", "building address", "M2.5 12L12 3.5l9.5 8.5M5.5 10v11h13V10M10 21v-6.5h4V21"],
      ["wifi", "Wi-Fi", "wireless internet network", "M2 9.2a14.5 14.5 0 0 1 20 0M5.5 13.2a9.4 9.4 0 0 1 13 0M9 16.9a4.4 4.4 0 0 1 6 0M12 20.5h.01"],
      ["lock", "Locked", "password secure private", "M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4M12 15v2.5"],
      ["unlock", "Unlocked", "open", "M5 11h14v10H5zM8 11V6.5a4 4 0 0 1 7.8-1.2M12 15v2.5"],
      ["key", "Key", "password door", "M2.5 7.5a5 5 0 1 0 10 0a5 5 0 1 0-10 0M11 11l10 10M16.5 16.5l3-3M20 20l1.8-1.8"],
      ["bulb", "Light bulb", "lamp idea", "M9 17.5c0-3-3.5-4-3.5-8.5a6.5 6.5 0 0 1 13 0c0 4.5-3.5 5.5-3.5 8.5zM10 21.5h4"],
      ["bed", "Bed", "bedroom sleep", "M2.5 20V5M2.5 17h19v3M21.5 17v-3a4 4 0 0 0-4-4H10v7M5.7 12h.6"],
      ["shower", "Shower", "bathroom wash", "M4 21.5V6a3.5 3.5 0 0 1 7-.5M7 9.5a5 4.5 0 0 1 10 0zM8 13.5l-.5 1.5M12 13.5V15M16 13.5l.5 1.5M7 18.5l-.5 1.5M12 18.5V20M17 18.5l.5 1.5"],
      ["fridge", "Fridge", "freezer kitchen cold", "M5.5 2h13v20h-13zM5.5 9h13M9 5v1M9 12.5v3.5"],
      ["trash", "Bin", "rubbish waste delete", "M3.5 6h17M9 6V2.5h6V6M5.5 6l1 15.5h11l1-15.5M10 10.5v7M14 10.5v7"],
      ["tools", "Tools", "hammer repair workshop", "M12.5 8.5l-9.3 9.3a2 2 0 0 0 3 3l9.3-9.3M8 6.5l4-4 9.5 9.5-3.5 3.5-4-4-1-1z"],
      ["scissors", "Scissors", "cut", "M3 6.5a3 3 0 1 0 6 0a3 3 0 1 0-6 0M3 17.5a3 3 0 1 0 6 0a3 3 0 1 0-6 0M8.5 8.5L21 18.5M8.5 15.5L21 5.5"],
    ],
    Things: [
      ["phone", "Phone", "call number telephone", "M4 3h4l2 5.5-2.6 2a12.5 12.5 0 0 0 6.1 6.1l2-2.6 5.5 2v4a1.5 1.5 0 0 1-1.6 1.5A17.5 17.5 0 0 1 2.5 4.6 1.5 1.5 0 0 1 4 3z"],
      ["email", "Email", "letter envelope post", "M2.5 5h19v14h-19zM3 6l9 7.5L21 6"],
      ["pin", "Place", "map address location", "M12 22C8.5 17.5 5 13.7 5 9.2a7 7 0 0 1 14 0c0 4.5-3.5 8.3-7 12.8zM9.8 9.2a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0"],
      ["clock", "Clock", "time hour", RING + "M12 6.5V12l4 2.5"],
      ["calendar", "Calendar", "date month", "M3 5h18v16H3zM3 10h18M8 2.5V6M16 2.5V6M7.5 13.8h.01M12 13.8h.01M16.5 13.8h.01M7.5 17.3h.01M12 17.3h.01"],
      ["bell", "Bell", "alarm reminder ring", "M12 3.5a6 6 0 0 1 6 6c0 4.5 1.3 6 3 8H3c1.7-2 3-3.5 3-8a6 6 0 0 1 6-6zM10 21.5h4M12 3.5V2"],
      ["quiet", "Quiet", "bell off mute silent do not disturb", "M8 5a6 6 0 0 1 10 4.5c0 2 .2 3.4.7 4.6M6 9.5c0 4.5-1.3 6-3 8h13.5M10 21.5h4M3 3l18 18"],
      ["book", "Book", "read library school", "M12 6C10 4.3 7 4 2.5 4v15.5c4.5 0 7.5.3 9.5 2 2-1.7 5-2 9.5-2V4C17 4 14 4.3 12 6zM12 6v15"],
      ["pencil", "Pencil", "write edit note", "M3 21l1.2-5L16.5 3.7l3.8 3.8L8 19.8zM13.5 6.7l3.8 3.8"],
      ["music", "Music", "note song sound", "M9 18V5.5L20.5 3v12.5M3.5 18a2.75 2.75 0 1 0 5.5 0a2.75 2.75 0 1 0-5.5 0M15 15.5a2.75 2.75 0 1 0 5.5 0a2.75 2.75 0 1 0-5.5 0"],
      ["camera", "Camera", "photo picture", "M2 7h5l2-3.5h6L17 7h5v13H2zM8 13.2a4 4 0 1 0 8 0a4 4 0 1 0-8 0"],
      ["gift", "Gift", "present birthday", "M2.5 8h19v4.5h-19zM4.5 12.5v9h15v-9M12 8v13.5M12 8C7.5 8 6 6.7 6 4.9A2.4 2.4 0 0 1 8.4 2.5C11 2.5 12 5 12 8zM12 8c4.5 0 6-1.3 6-3.1A2.4 2.4 0 0 0 15.6 2.5C13 2.5 12 5 12 8"],
      ["tag", "Price tag", "sale shop label", "M3 3h8.5L21.5 13 13 21.5 3 11.5zM6.3 7.7a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0"],
      ["ticket", "Ticket", "event entry admit", "M2 6h20v3.7a2.3 2.3 0 0 0 0 4.6V18H2v-3.7a2.3 2.3 0 0 0 0-4.6zM14.5 6v1.5M14.5 11.2v1.6M14.5 16.5V18"],
      ["money", "Money", "coins cash pay", "M2 6h20v12H2zM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0M5.5 12h.01M18.5 12h.01"],
      ["cake", "Cake", "birthday party", "M3.5 21.5V12h17v9.5zM3.5 16c2.1 2 3.5 2 5.7 0 2.1 2 3.5 2 5.6 0 2.2 2 3.6 2 5.7 0M8 12V8.5M12 12V8.5M16 12V8.5M8 4.5h.01M12 4.5h.01M16 4.5h.01"],
    ],
    Signs: [
      ["check", "Tick", "yes done ok", "M3.5 13l6 6L20.5 6"],
      ["cross", "Cross", "no wrong close", "M5 5l14 14M19 5L5 19"],
      ["plus", "Plus", "add more", "M12 4v16M4 12h16"],
      ["star", "Star", "favourite best", "M12 1.8L14.6 9.2L22.5 9.4L16.2 14.2L18.5 21.7L12 17.2L5.5 21.7L7.8 14.2L1.5 9.4L9.4 9.2z", FILL],
      ["heart", "Heart", "love favourite", "M12 21.5C5.5 16 1.8 12.5 1.8 8.3A5.3 5.3 0 0 1 7.1 3C9.2 3 11 4.1 12 6C13 4.1 14.8 3 16.9 3A5.3 5.3 0 0 1 22.2 8.3C22.2 12.5 18.5 16 12 21.5z", FILL],
      ["warning", "Warning", "danger caution attention", "M12 2.8L22 20.5H2zM12 9.5v4.8M12 17.3h.01"],
      ["info", "Information", "help about", RING + "M12 11v6M12 7.2h.01"],
      ["question", "Question", "help what", RING + "M9.2 9.5a2.8 2.8 0 1 1 4 2.6c-.9.4-1.2 1-1.2 2M12 17.2h.01"],
      ["noentry", "No entry", "stop forbidden keep out", "M12 1.5a10.5 10.5 0 1 1 0 21a10.5 10.5 0 1 1 0-21zM5.5 9.8v4.4h13V9.8z", FILL],
      ["nosmoking", "No smoking", "cigarette forbidden", RING + "M5.3 5.3l13.4 13.4M6 14h4.5M6 15h4.5M16.5 12.5c.6-2.2-2.2-2.5-1.5-4.5"],
      ["power", "Power", "on off switch", "M12 2.5V12M7 5.7a8.3 8.3 0 1 0 10 0"],
      ["smile", "Smile", "happy face good", RING + "M8.7 9.5h.01M15.3 9.5h.01M7.5 14.2c2 3.2 7 3.2 9 0"],
      ["sad", "Sad", "unhappy face bad", RING + "M8.7 9.5h.01M15.3 9.5h.01M7.5 16.7c2-3.2 7-3.2 9 0"],
    ],
    Arrows: [
      ["up", "Arrow up", "north", "M12 1.5L22 12.5H16V22.5H8V12.5H2z", FILL],
      ["down", "Arrow down", "south", "M12 22.5L2 11.5H8V1.5H16V11.5H22z", FILL],
      ["left", "Arrow left", "west back", "M1.5 12L12.5 2V8H22.5V16H12.5V22z", FILL],
      ["right", "Arrow right", "east next", "M22.5 12L11.5 22V16H1.5V8H11.5V2z", FILL],
    ],
    Packing: [
      ["box", "Box", "parcel storage moving", "M3 7.3L12 2.8l9 4.5v9.4l-9 4.5-9-4.5zM3 7.3l9 4.5 9-4.5M12 11.8v9.4"],
      ["fragile", "Fragile", "glass handle with care", "M6 2.5h12l-1 7.2a5 5 0 0 1-10 0zM12 14.5v7M7.5 21.5h9M13 2.5l-2 3.5 2.5 1.5-1.5 2.5"],
      ["thisway", "This side up", "arrows upright", "M7 17V3.5M2.8 8L7 3.5 11.2 8M17 17V3.5M12.8 8L17 3.5 21.2 8M3 21.5h18"],
      ["keepdry", "Keep dry", "umbrella rain", "M2.5 13.5a9.5 9.5 0 0 1 19 0zM12 13.5v6a2.2 2.2 0 0 1-4.4 0M12 4V2.5M4 2.5L3 5M20 2.5L21 5"],
      ["recycle", "Recycle", "reuse environment", "M8.3 7.6L10.5 3.6L13.7 3.6L17 9.3M18.3 5.2L17 9.3L12.8 8.4M18.5 12.5L20.9 16.4L19.3 19.2L12.7 19.2M15.6 22.4L12.7 19.2L15.6 16M9.2 18.9L4.6 19L3 16.2L6.3 10.5M2.1 11.4L6.3 10.5L7.6 14.6"],
      ["truck", "Lorry", "delivery truck shipping", "M3.7 17.5H1.5V5H14v12.5H9.3M14 9h4.5l4 4.5v4h-1.7M14 17.5h1.2M3.9 18a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0-5.2 0M15.4 18a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0-5.2 0"],
      ["cart", "Trolley", "shopping cart shop", "M1.5 3h3.3L7.5 15.5h11.3L21.5 6.5H5.6M8 20a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0M16 20a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0"],
    ],
    Food: [
      ["food", "Food", "meal restaurant fork knife", "M7 2.5v19M3.5 2.5V7a3.5 3.5 0 0 0 7 0V2.5M18.5 21.5v-19c-3 1.5-4.5 5.5-4.5 11h4.5"],
      ["coffee", "Coffee", "tea cup drink hot", "M3.5 9H17v7a5 5 0 0 1-5 5H8.5a5 5 0 0 1-5-5zM17 11h1.5a3 3 0 0 1 0 6H17M8 2.5v3M12.5 2.5v3"],
      ["bread", "Bread", "bakery toast loaf", "M5.5 21V12.5A4.7 4.7 0 0 1 7 3.5H17A4.7 4.7 0 0 1 18.5 12.5V21z"],
      ["milk", "Milk", "dairy bottle lactose allergen", "M8.5 2.5h7M9.5 2.5V7L6.5 11.5v10h11v-10L14.5 7V2.5M6.5 14.5h11"],
      ["egg", "Egg", "allergen", "M12 2.5C8 2.5 5 9 5 14a7 7 0 0 0 14 0C19 9 16 2.5 12 2.5z"],
      ["fish", "Fish", "seafood allergen", "M2 12C5.5 6 12 5.5 16.5 12 12 18.5 5.5 18 2 12zM16.5 12L22 6.5v11zM7 11h.01"],
      ["gluten", "Gluten", "wheat grain flour allergen", "M12 22.5V9M12 8C9.8 6 9.8 4 12 1.5 14.2 4 14.2 6 12 8zM12 13.5C8.5 13.5 6 11.5 6 8 9.5 8 12 10 12 13.5zM12 13.5C15.5 13.5 18 11.5 18 8 14.5 8 12 10 12 13.5zM12 19.5C8.5 19.5 6 17.5 6 14 9.5 14 12 16 12 19.5zM12 19.5C15.5 19.5 18 17.5 18 14 14.5 14 12 16 12 19.5z"],
      ["nut", "Nuts", "acorn hazelnut peanut allergen", "M3.5 11C3.5 7.5 7 5.5 12 5.5s8.5 2 8.5 5.5zM5.5 11c0 5 3 8.5 6.5 11 3.5-2.5 6.5-6 6.5-11M12 5.5V2"],
      ["apple", "Apple", "fruit", "M12 7.5C9 5.5 4 6.5 4 12.5c0 5 3.5 9 6 9 .9 0 1.3-.5 2-.5s1.1.5 2 .5c2.5 0 6-4 6-9 0-6-5-7-8-5zM12 7.5C12 5 13 3 15.5 2"],
      ["chilli", "Chilli", "hot spicy pepper", "M13 8c0 6-4 10-10.5 11.5C9 23.5 20.5 19 20.5 8.5c0-2-1.5-3-3.7-3S13 6.3 13 8zM16.8 5.5c0-1.5.7-2.7 2.2-3.5"],
    ],
    Health: [
      ["medicine", "Medicine", "pill tablet capsule", "M3.9 11.9l8-8a5.8 5.8 0 0 1 8.2 8.2l-8 8a5.8 5.8 0 0 1-8.2-8.2zM8 8l8 8"],
      ["firstaid", "First aid", "medical kit emergency", "M2.5 7h19v14h-19zM8.5 7V3h7v4M12 10.5v7M8.5 14h7"],
      ["drop", "Drop", "water liquid blood", "M12 2.5C8 7.5 5.5 11 5.5 15a6.5 6.5 0 0 0 13 0c0-4-2.5-7.5-6.5-12.5z"],
    ],
    Nature: [
      ["sun", "Sun", "day light warm", "M7.5 12a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0-9 0M12 1.5V4M12 20v2.5M1.5 12H4M20 12h2.5M4.6 4.6l1.7 1.7M17.7 17.7l1.7 1.7M19.4 4.6l-1.7 1.7M6.3 17.7l-1.7 1.7"],
      ["moon", "Moon", "night sleep", "M20.5 14.5A9 9 0 1 1 9.5 3.5a7.2 7.2 0 0 0 11 11z"],
      ["snowflake", "Snowflake", "cold frozen freezer winter", "M12 2L12 22M9.2 3.4L12 6.2L14.8 3.4M14.8 20.6L12 17.8L9.2 20.6M20.7 7L3.3 17M18 5.3L17 9.1L20.8 10.1M6 18.7L7 14.9L3.2 13.9M20.7 17L3.3 7M20.8 13.9L17 14.9L18 18.7M3.2 10.1L7 9.1L6 5.3"],
      ["flame", "Flame", "fire hot flammable", "M12 22a7.3 7.3 0 0 1-7.3-7.3c0-3.7 2.6-5.2 3.3-8.2 1.5.8 2.3 2 2.5 3.5C12.5 8.3 13 5.5 12 2c4.3 2.6 7.3 7.3 7.3 12.7A7.3 7.3 0 0 1 12 22zM12 18h.01"],
      ["leaf", "Leaf", "eco vegan vegetarian", "M5.5 18.5C3 10 9 3.5 20.5 3.5c0 11.5-6.5 17.5-15 15zM2.5 21.5L14 10"],
      ["plant", "Plant", "pot garden seed", "M6.5 14.5h11l-1.5 7H8zM12 14.5V8M12 11C7.5 11 5 9 5 5c4 0 7 2 7 6zM12 8.5C12 5 14.5 2.5 19 2.5c0 4-2.5 6-7 6"],
    ],
    "People and pets": [
      ["person", "Person", "user name contact", "M7.5 7a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0-9 0M3.5 21.5c0-5 3.5-7 8.5-7s8.5 2 8.5 7z"],
      ["baby", "Baby", "pram child", "M3 11.5h15.5a7.75 7.75 0 0 1-15.5 0zM10.7 11.5V3.7A7.7 7.7 0 0 0 3 11.5M18.5 11.5l1.2-4.5h2M6 21.5h.01M15.5 21.5h.01"],
      ["cat", "Cat", "pet animal", "M4 3l4.5 3.8a10 10 0 0 1 7 0L20 3v10.5a8 8 0 0 1-16 0zM9 11.8h.01M15 11.8h.01M10.2 16.2L12 17l1.8-.8"],
      ["dog", "Dog", "pet animal", "M7 5.5C9.5 3 14.5 3 17 5.5v8.5a5 7 0 0 1-10 0zM7 5.5C4 4 1.5 7 2 13c.2 2.2 3 2.2 3.5 0L7 9M17 5.5c3-1.5 5.5 1.5 5 7.5-.2 2.2-3 2.2-3.5 0L17 9M10.3 10.5h.01M13.7 10.5h.01M11.5 15.5h1"],
      ["paw", "Paw", "pet animal dog cat", "M12 11C15 11 18.5 14.5 18.5 18C18.5 20.2 16.7 21.7 14.6 21.2C12.9 20.8 11.1 20.8 9.4 21.2C7.3 21.7 5.5 20.2 5.5 18C5.5 14.5 9 11 12 11zM6 11.5a2.2 2.8 0 1 1 0-5.6a2.2 2.8 0 1 1 0 5.6zM18 11.5a2.2 2.8 0 1 1 0-5.6a2.2 2.8 0 1 1 0 5.6zM9.3 7.5a2.2 2.8 0 1 1 0-5.6a2.2 2.8 0 1 1 0 5.6zM14.7 7.5a2.2 2.8 0 1 1 0-5.6a2.2 2.8 0 1 1 0 5.6z", FILL],
    ],
    Travel: [
      ["car", "Car", "vehicle garage parking", "M4 11.5L6.3 5h11.4L20 11.5M2.5 11.5h19V18h-19zM5.5 18v3M18.5 18v3M6.5 14.8h.01M17.5 14.8h.01"],
      ["bike", "Bicycle", "cycle", "M1.5 16.5a4 4 0 1 0 8 0a4 4 0 1 0-8 0M14.5 16.5a4 4 0 1 0 8 0a4 4 0 1 0-8 0M5.5 16.5L9 9h6.5M12 16.5H5.5M9 9l3 7.5L15.5 9M18.5 16.5L15 5.5h2.5M7.5 6.5h3"],
      ["plane", "Plane", "flight airport travel", "M12 1C13.2 1 14 2.5 14 4.2V8.5L22.5 14V16.5L14 14V18.8L16.7 20.8V22.7L12 21.5L7.3 22.7V20.8L10 18.8V14L1.5 16.5V14L10 8.5V4.2C10 2.5 10.8 1 12 1z", FILL],
      ["suitcase", "Suitcase", "luggage bag travel", "M4 7h16v13H4zM9 7V3h6v4M9 7v13M15 7v13"],
    ],
    Devices: [
      ["mobile", "Mobile phone", "smartphone", "M6 2h12v20H6zM11 18.5h2"],
      ["computer", "Computer", "laptop pc", "M4.5 4h15v11h-15zM1.5 19.5h21"],
      ["tv", "TV", "television screen", "M2 6.5h20V18H2zM8 21.5h8M8 2.5l4 4 4-4"],
      ["printer", "Printer", "print paper", "M7 8.5V2.5h10v6M7 17.5H2.5v-9h19v9H17M7 14h10v7.5H7z"],
      ["router", "Router", "modem network internet", "M2 13h20v7.5H2zM6 13V4M18 13V4M6 16.8h.01M10 16.8h.01M15 16.8h3"],
      ["cable", "Network cable", "ethernet plug lan", "M4.5 2.5h15V13H16v4.5H8V13H4.5zM9 2.5v4M12 2.5v4M15 2.5v4M12 17.5v4.5"],
      ["usb", "USB", "cable connector", "M12 21V2.5M9 5.5l3-3 3 3M12 17.5c0-3.5-6-2-6-7M12 14.5c0-3 6-2 6-6M6 9.5h.01M17 7h2v1.5h-2zM11 21.5h2"],
      ["bluetooth", "Bluetooth", "wireless", "M6 7.2l11.5 9.3L12 21.5v-19l5.5 5L6 16.8"],
      ["plug", "Plug", "power socket mains", "M8 2.5V8M16 2.5V8M4.5 8h15v3a7.5 7.5 0 0 1-15 0zM12 18.5v3.5"],
      ["battery", "Battery", "charge power", "M1.5 7H19v10H1.5zM22.5 10.5v3M5.5 10.5v3M10 10.5v3"],
      ["bolt", "Electricity", "lightning voltage power danger", "M14.5 1L3.5 14H10.5L9 23L20.5 9.5H13z", FILL],
    ],
    Laundry: [
      ["wash", "Machine wash", "washing laundry water", TUB],
      ["wash30", "Wash at 30", "washing laundry temperature", "M2 5l2.5 15.5h15L22 5M7.5 10.5h3.3l-1.8 2.3a2 2 0 1 1-1.7 3.2M13.5 12.5a1.9 1.9 0 0 1 3.8 0v2.5a1.9 1.9 0 0 1-3.8 0z"],
      ["nowash", "Do not wash", "washing laundry", TUB + "M4 2.5l16 19M20 2.5l-16 19"],
      ["bleach", "Bleach", "laundry whitening triangle", "M12 3L22 20.5H2z"],
      ["tumbledry", "Tumble dry", "dryer laundry", DRYER],
      ["nodryer", "Do not tumble dry", "dryer laundry", DRYER + "M3 3l18 18M21 3L3 21"],
      ["iron", "Iron", "ironing laundry", "M2 19c0-5 3-8 8-8h9M7 6h10.5a1.5 1.5 0 0 1 1.5 1.3L21.5 19H2"],
    ],
  };

  const paths = new Map(), list = [];
  for (const [group, icons] of Object.entries(GROUPS)) {
    for (const [name, label, words, d, fill = false] of icons) {
      list.push({ name, label, group, tags: words.split(" ") });
      paths.set(name, { d, fill, viewBox: 24 });
    }
  }

  // { d, fill, viewBox } or null when there is no such icon.
  const path = (name) => paths.get(name) ?? null;

  TP.icons = { list, path };
})();
