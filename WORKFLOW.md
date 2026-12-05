# Voice-controlled carousel: how it works

You speak in the browser, the agent understands you, and the agent tells the page to move the carousel.

## The parts

| Part | Where it runs | Its job |
|---|---|---|
| Web page (`my-app`) | Your browser | Shows the carousel, captures the mic, plays the replies |
| Token route (`my-app/app/api/token/route.ts`) | Your Next.js server | Gives the browser a pass to join a room |
| LiveKit Cloud | Internet | Carries audio and messages between browser and agent |
| Agent (`my-agent/src/agent.py`) | Your computer | Listens, decides what to do, replies |

## Big picture

```
┌──────────────┐    your voice     ┌───────────────┐    your voice     ┌──────────────┐
│              │ ────────────────▶ │               │ ────────────────▶ │              │
│   BROWSER    │   agent's voice   │ LIVEKIT CLOUD │   agent's voice   │    AGENT     │
│  (carousel)  │ ◀──────────────── │    (room)     │ ◀──────────────── │  (agent.py)  │
│              │    RPC request    │               │    RPC request    │              │
│              │ ◀──────────────── │               │ ◀──────────────── │              │
│              │    slide number   │               │    slide number   │              │
│              │ ────────────────▶ │               │ ────────────────▶ │              │
└──────────────┘                   └───────────────┘                   └──────────────┘
```

**RPC** means the agent runs a function that lives in your web page and gets the answer back.

## Step 1: Connecting

```
 Agent is already running and registered as "assistant-13e0" (deployment "local")
                                   │
 You open the page ── the page gets ready to receive RPC requests
                                   │
 You click "Start voice control"
                                   │
                                   ▼
 Browser ──"give me a pass"──▶ /api/token
 Browser ◀──token + server address── /api/token
                                   │
                                   ▼
 Browser joins a new room on LiveKit Cloud and turns on the mic
                                   │
                                   ▼
 LiveKit Cloud sends your agent into the same room
                                   │
                                   ▼
 Agent greets you: "You can say next, previous, or a slide number"
```

## Step 2: One voice command

Example: you say **"next"**.

```
 You say "next"
      │
      ▼
 Browser sends the audio  ──▶  LiveKit Cloud  ──▶  Agent
                                                     │
                                                     ▼
                                      Removes background noise
                                                     │
                                                     ▼
                                      Speech to text:  "next"
                                      (and detects that you finished talking)
                                                     │
                                                     ▼
                                      AI model picks a tool:
                                      move_carousel("next", 1)
                                                     │
                                                     ▼
 Page runs "carousel.move"  ◀────── RPC ──────  _call_page()
      │
      ▼
 Carousel slides from 1 to 2
      │
      └──── { moved: true, current_slide: 2, total_slides: 5 } ────▶  Agent
                                                     │
                                                     ▼
                                      AI model writes a reply: "Slide two."
                                                     │
                                                     ▼
 You hear "Slide two."  ◀──────────────────  Text to speech
```

## How the agent chooses what to do

```
                          What did you say?
                                 │
     ┌───────────────┬───────────┴───────┬───────────────────┬──────────────────┐
     ▼               ▼                   ▼                   ▼                  ▼
 "next"          "slide four"      "which slide        "goodbye"          unclear or
 "go back"       "first one"        is this?"                             off-topic
 "skip two"          │                   │                   │                  │
     │               │                   │                   │                  │
     ▼               ▼                   ▼                   ▼                  ▼
 move_carousel   go_to_slide      get_current_slide      end_call         no tool; asks
     │               │                   │                   │           a question or
     ▼               ▼                   ▼                   ▼           says it can
 carousel.move   carousel.goTo     carousel.get       room is closed      only change
                                                                          slides
```

For "the last one", the agent first checks how many slides there are, then jumps there.

## Clicking the arrows

```
 You click an arrow ──▶ carousel moves (the agent is not told)

 Later: "which slide am I on?" ──▶ agent asks the page ──▶ correct answer
```

The page always holds the real slide number. The agent asks instead of remembering.

## Ending

```
 "Goodbye" ──▶ end_call ──▶ agent says goodbye ──▶ room is deleted ──▶ page shows "Voice control is off"

 Or click "Stop" ──▶ browser leaves the room
```

## When something goes wrong

| What happens | What you see or hear |
|---|---|
| Agent is not running | After about 20 seconds the page shows "The agent is not connected". Click "Stop", start the agent, and try again |
| Mic permission is blocked | An error message under the button |
| You ask for slide 9 | The page refuses, and the agent says there is no such slide |
| "Next" on the last slide | Nothing moves, and the agent says so |
| Page does not answer in 5 seconds | The agent is told it is unknown whether the slide changed |

## How to run it

Use two terminals.

```bash
# Terminal 1: the agent
cd my-agent
uv run src/agent.py start

# Terminal 2: the web page
cd my-app
bun run dev
```

Wait for `registered worker` in terminal 1, open the address printed in terminal 2, and click **Start voice control**.

## Where each step lives in the code

| Step | File | Function |
|---|---|---|
| Show the page | `my-app/app/page.tsx` | `Home` |
| Start and stop button, status | `my-app/components/voice-carousel.tsx` | `VoiceCarousel` |
| Receive RPC requests | `my-app/components/voice-carousel.tsx` | `useCarouselRpc` |
| The slides | `my-app/components/carousel-demo.tsx` | `CarouselDemo` |
| Create the token | `my-app/app/api/token/route.ts` | `POST` |
| Set up speech and AI models | `my-agent/src/agent.py` | `entrypoint` |
| Agent behaviour and tools | `my-agent/src/agent.py` | `CarouselAgent` |
| Send RPC requests | `my-agent/src/agent.py` | `_call_page` |

## Current limit

This setup is for your own computer. The token route has no login and only works in development.
