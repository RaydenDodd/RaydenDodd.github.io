window.GAMES = [
  {
    id: "tank-game",
    title: "Tank Game",
    desc:
      "Top-down tank combat game inspired by classic Wii Tanks style gameplay. Fight AI enemy tanks with distinct behaviors across multiple levels and a final boss.",
    tags: ["JavaScript", "Game Dev", "AI"],
    repo: "https://github.com/RaydenDodd/TankGame",
    play: "https://raydendodd.github.io/TankGame/",
    sections: [
      {
        heading: "Overview",
        body:
          "A top-down tank combat game where you navigate maze-like levels and battle enemy tanks with different personalities and weapon behaviors. Difficulty increases across levels, ending with a boss fight."
      },
      {
        heading: "How to Play",
        body:
          "Move with WASD (W/S forward/back, A/D rotate), aim with the mouse, click to shoot. Space bar drops bombs (they explode after some time. Shoot bombs to detonate faster). Enemies chase and shoot when you enter certain ranges."
      }
    ],
    screenshots: [
      { src: "../assets/IMG_0217.png", alt: "Tank Game gameplay screenshot" },
      { src: "../assets/IMG_0218.png", alt: "Tank Game enemy AI screenshot" },
      { src: "../assets/IMG_0219.png", alt: "Tank Game level screenshot" }
    ],
    youtube: [
      { id: "XolcPhJhPrc", label: "Tanks Game - Rayden & Tyler" }
    ]
  },
  {
    id: "f-the-dealer",
    title: "F*** The Dealer",
    desc: "Dealer/player card tracker with hidden dealer view, shuffle reset support, and mobile-friendly game display.",
    tags: ["JavaScript", "Card Game", "Mobile", "Dealer"],
    repo: "https://github.com/RaydenDodd/CardGames",
    play: "https://raydendodd.github.io/CardGames/Games/FTheDealer/",
    category: "Card Games",
    sections: [
      {
        heading: "Overview",
        body: "A compact dealer-mode card tracker built for one user. Dealer mode draws cards privately, and player mode reveals the seen board state without showing the current dealer card."
      },
      {
        heading: "How to Play",
        body: "Use Dealer mode to draw a shuffled card into the current dealer hand. Switch to Player mode to show the board state and rank counts. Reset shuffles the deck and clears board progress."
      }
    ]
  },
  {
    id: "thirty-one",
    title: "31 / Blitz",
    desc: "A mobile-first multiplayer 31 table with room-code joining, host controls, live draw/discard turns, and reusable realistic card rendering.",
    tags: ["JavaScript", "Multiplayer", "Card Game", "WebSocket"],
    repo: "https://github.com/RaydenDodd/CardGames",
    play: "https://raydendodd.github.io/CardGames/Games/31/",
    category: "Card Games",
    sections: [
      {
        heading: "Overview",
        body: "A Jackbox-style 31 card game where one player creates a room and everyone else joins from their phone or computer with a code and name. The table is live through a WebSocket server while the frontend stays on GitHub Pages."
      },
      {
        heading: "How to Play",
        body: "Each player starts with 3 cards. On your turn, draw from the deck or the discard pile, then discard one card. Your best score is the highest same-suit total, with aces worth 11 and face cards worth 10."
      }
    ]
  }
];
