import { RoomAgentDispatch, RoomConfiguration } from "@livekit/protocol"
import { AccessToken } from "livekit-server-sdk"

/** Creates a short-lived token for a new room and asks the agent to join it. */
export async function POST() {
  // This endpoint has no login, so anyone who can reach it can use the LiveKit
  // project. Add authentication before removing this check.
  if (process.env.NODE_ENV !== "development") {
    return Response.json(
      { error: "Token endpoint is only enabled in development" },
      { status: 403 }
    )
  }

  const {
    LIVEKIT_URL,
    LIVEKIT_API_KEY,
    LIVEKIT_API_SECRET,
    AGENT_NAME,
    AGENT_DEPLOYMENT,
  } = process.env

  if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET || !AGENT_NAME) {
    return Response.json(
      { error: "LiveKit settings are missing from .env.local" },
      { status: 500 }
    )
  }

  const token = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
    identity: `web-${crypto.randomUUID()}`,
    ttl: "10m",
  })
  token.addGrant({ roomJoin: true, room: `carousel-${crypto.randomUUID()}` })
  // The agent to dispatch is chosen here, never by the browser.
  token.roomConfig = new RoomConfiguration({
    agents: [
      new RoomAgentDispatch({
        agentName: AGENT_NAME,
        deployment: AGENT_DEPLOYMENT ?? "",
      }),
    ],
  })

  return Response.json(
    { server_url: LIVEKIT_URL, participant_token: await token.toJwt() },
    { status: 201 }
  )
}
