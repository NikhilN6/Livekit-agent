import { VoiceCarousel } from "@/components/voice-carousel";

/** Home page: shows the voice-controlled carousel in the center. */
export default function Home() {
  return (
    <main className="flex flex-1 items-center justify-center px-16">
      <VoiceCarousel />
    </main>
  );
}
