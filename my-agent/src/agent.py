import json
import logging
from typing import Literal

from dotenv import load_dotenv
from livekit import rtc
from livekit.agents import (
    Agent,
    AgentServer,
    AgentSession,
    JobContext,
    RunContext,
    ToolError,
    TurnHandlingOptions,
    cli,
    function_tool,
    get_job_context,
    inference,
    room_io,
)
from livekit.agents.beta.tools import EndCallTool
from livekit.plugins import (
    ai_coustics,
)

logger = logging.getLogger("agent-assistant-13e0")

load_dotenv(".env.local")


# Error code the web page uses for messages that are meant for the user.
CAROUSEL_ERROR = 1

INSTRUCTIONS = """You are a voice controller for a carousel of numbered slides shown on the user's screen. The user changes slides by talking to you.

# Output rules

Your replies are spoken aloud.

- Use plain spoken text, with no lists, markdown, code, or emojis.
- Keep replies very short. After a slide change, just say where the carousel is now, such as "Slide two."
- Never mention tool names, parameters, or raw results.

# Changing slides

- Act immediately on a clear request. Do not ask for confirmation.
- Understand natural phrasing. "Next", "go forward", or "skip this one" means move forward one slide. "Back", "go back", or "the one before" means move back one slide.
- For several slides at once, such as "skip ahead two", move that many steps in a single call.
- For a particular slide, such as "slide four" or "the first one", go straight to it. For "the last one", first check how many slides there are.
- The user can also change slides by clicking, so never rely on memory for the current position. Check the page when asked which slide is showing or how many there are.
- Only change slides when the user asks for it. Questions such as "which slide is this?" get an answer without moving.
- If it is unclear whether or where the user wants to move, ask one short question.
- Never say the slide changed unless a tool result shows that it did.
- If the carousel cannot move any further, or the slide does not exist, say so briefly. Do not wrap around to the other end unless the user asks.

# Limits

You can only move between slides. You cannot see, describe, or edit what is on them. If asked for something else, say briefly that you can only change slides."""


# Voice agent that controls the carousel on the user's web page.
class CarouselAgent(Agent):
    # Sets the instructions and adds the tool that ends the call.
    def __init__(self) -> None:
        super().__init__(
            instructions=INSTRUCTIONS,
            tools=[
                EndCallTool(
                    end_instructions="Say a brief goodbye.",
                    # Disconnects the web page too.
                    delete_room=True,
                ),
            ],
        )

    # Greets the user when the session starts.
    async def on_enter(self) -> None:
        await self.session.generate_reply(
            instructions="Greet the user in one short sentence and tell them they can say next, previous, or a slide number.",
            allow_interruptions=True,
        )

    # Shared by all carousel tools; turns page errors into ToolError.
    async def _call_page(
        self, context: RunContext, method: str, payload: dict[str, str | int]
    ) -> dict[str, int | bool]:
        """Run an RPC method on the web page and return the carousel's state."""
        participant = context.session.room_io.linked_participant
        if not participant:
            raise ToolError("No web page is connected.")

        try:
            response = await get_job_context().room.local_participant.perform_rpc(
                destination_identity=participant.identity,
                method=method,
                payload=json.dumps(payload),
                response_timeout=5.0,
            )
        except rtc.RpcError as e:
            logger.warning("%s failed: %s %s", method, e.code, e.message)
            if e.code == CAROUSEL_ERROR:
                raise ToolError(e.message) from e
            raise ToolError(
                "The page did not respond, so it is unknown whether the slide changed."
            ) from e

        logger.info("%s -> %s", method, response)
        return json.loads(response)

    # Tool: move forward or back from the current slide.
    @function_tool()
    async def move_carousel(
        self,
        context: RunContext,
        direction: Literal["next", "previous"],
        steps: int = 1,
    ) -> dict[str, int | bool]:
        """Move the carousel forward or backward from the slide now showing.

        Use this for "next", "previous", or moving a number of slides. For a particular
        slide number, use go_to_slide instead. The carousel stops at either end.

        Args:
            direction: "next" to go forward, "previous" to go back.
            steps: How many slides to move, at least 1.
        """
        return await self._call_page(
            context, "carousel.move", {"direction": direction, "steps": steps}
        )

    # Tool: jump to a slide number.
    @function_tool()
    async def go_to_slide(
        self, context: RunContext, slide_number: int
    ) -> dict[str, int | bool]:
        """Show a particular slide.

        Use this when the user names a slide or asks for the first or last slide.

        Args:
            slide_number: The slide to show, counting from 1.
        """
        return await self._call_page(context, "carousel.goTo", {"slide": slide_number})

    # Tool: read the current slide and total count.
    @function_tool()
    async def get_current_slide(self, context: RunContext) -> dict[str, int | bool]:
        """Check which slide is showing and how many there are, without moving."""
        return await self._call_page(context, "carousel.get", {})


server = AgentServer()


# Runs once per room: builds the voice pipeline and starts the agent.
@server.rtc_session(agent_name="assistant-13e0")
async def entrypoint(ctx: JobContext):
    session = AgentSession(
        stt=inference.STT(
            model="assemblyai/assemblyai-stt-3-7-realtime-agent", language="en"
        ),
        stt_context_options={"keyterm_detection": {"enabled": True}},
        llm=inference.LLM(
            model="google/gemma-4-31b-it",
        ),
        tts=inference.TTS(
            model="cartesia/sonic-3",
            voice="a167e0f3-df7e-4d52-a9c3-f949145efdab",
            language="en-US",
        ),
        expressive=True,
        turn_handling=TurnHandlingOptions(
            turn_detection=inference.TurnDetector(),
            preemptive_generation={"enabled": False},
        ),
        vad=inference.VAD(),
    )

    await session.start(
        agent=CarouselAgent(),
        room=ctx.room,
        room_options=room_io.RoomOptions(
            audio_input=room_io.AudioInputOptions(
                noise_cancellation=ai_coustics.audio_enhancement(
                    model=ai_coustics.EnhancerModel.QUAIL_VF_S,
                ),
            ),
        ),
    )


if __name__ == "__main__":
    cli.run_app(server)
