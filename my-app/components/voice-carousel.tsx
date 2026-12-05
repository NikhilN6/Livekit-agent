"use client"

import * as React from "react"
import {
  RoomAudioRenderer,
  SessionProvider,
  StartAudio,
  useAgent,
  useSession,
} from "@livekit/components-react"
import { RpcError, TokenSource, type Room } from "livekit-client"

import { CarouselDemo } from "@/components/carousel-demo"
import { Button } from "@/components/ui/button"
import type { CarouselApi } from "@/components/ui/carousel"

// Gets the LiveKit URL and token from our own API route.
const tokenSource = TokenSource.endpoint("/api/token")

// Errors with this code carry a message the agent can pass on to the user.
const CAROUSEL_ERROR = 1

/** Lets the agent read and move the carousel through RPC calls. */
function useCarouselRpc(room: Room, api: CarouselApi) {
  React.useEffect(() => {
    if (!api) return

    // Number of slides in the carousel.
    const total = () => api.scrollSnapList().length
    // The reply sent to the agent. Slide numbers start at 1.
    const state = (moved: boolean) =>
      JSON.stringify({
        moved,
        current_slide: api.selectedScrollSnap() + 1,
        total_slides: total(),
      })
    // Scrolls to a slide (index starts at 0) and reports the result.
    const scrollTo = (index: number) => {
      const moved = index !== api.selectedScrollSnap()
      api.scrollTo(index)
      return state(moved)
    }

    // Move forward or back by a number of slides.
    room.registerRpcMethod("carousel.move", async ({ payload }) => {
      const { direction, steps } = JSON.parse(payload)
      if (
        (direction !== "next" && direction !== "previous") ||
        !Number.isInteger(steps) ||
        steps < 1
      ) {
        throw new RpcError(CAROUSEL_ERROR, "That is not a valid move.")
      }
      const offset = direction === "next" ? steps : -steps
      const target = api.selectedScrollSnap() + offset
      // Stop at either end instead of wrapping around.
      return scrollTo(Math.min(Math.max(target, 0), total() - 1))
    })

    // Jump to a particular slide.
    room.registerRpcMethod("carousel.goTo", async ({ payload }) => {
      const { slide } = JSON.parse(payload)
      if (!Number.isInteger(slide) || slide < 1 || slide > total()) {
        throw new RpcError(
          CAROUSEL_ERROR,
          `There is no slide ${slide}. Slides go from 1 to ${total()}.`
        )
      }
      return scrollTo(slide - 1)
    })

    // Report the current slide without moving.
    room.registerRpcMethod("carousel.get", async () => state(false))

    // Remove the handlers when the carousel or room changes.
    return () => {
      room.unregisterRpcMethod("carousel.move")
      room.unregisterRpcMethod("carousel.goTo")
      room.unregisterRpcMethod("carousel.get")
    }
  }, [room, api])
}

/** The carousel with a button to start and stop voice control. */
export function VoiceCarousel() {
  const session = useSession(tokenSource)
  const agent = useAgent(session)
  const [api, setApi] = React.useState<CarouselApi>()
  const [error, setError] = React.useState<string | null>(null)

  useCarouselRpc(session.room, api)

  const isStopped = session.connectionState === "disconnected"

  // Connects to the room, turns on the mic and shows any error.
  async function start() {
    setError(null)
    try {
      await session.start()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      await session.end()
    }
  }

  // Text shown under the button.
  let status = "Voice control is off"
  if (agent.state === "failed") {
    // Also reached for a moment after a normal goodbye, so keep it neutral.
    status = "The agent is not connected"
  } else if (!isStopped) {
    status = agent.canListen
      ? `Agent is ${agent.state === "pre-connect-buffering" ? "listening" : agent.state}`
      : "Connecting…"
  }

  return (
    <SessionProvider session={session}>
      <div className="flex w-full flex-col items-center gap-6">
        <CarouselDemo setApi={setApi} />
        <Button size="lg" onClick={isStopped ? start : () => session.end()}>
          {isStopped ? "Start voice control" : "Stop"}
        </Button>
        <p role="status" className="text-sm text-muted-foreground">
          {status}
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <RoomAudioRenderer />
        <StartAudio label="Click to hear the agent" />
      </div>
    </SessionProvider>
  )
}
