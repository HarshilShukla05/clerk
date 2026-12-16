"""GPU-free checks for the helper used by both Whisper entry points."""
import unittest
from types import SimpleNamespace
from unittest.mock import Mock

from local_whisper import transcribe_robust


def segment(text, probability=0.05):
    return SimpleNamespace(text=text, start=0, end=1.235, no_speech_prob=probability)


class TranscribeTest(unittest.TestCase):
    def run_passes(self, *passes, device="cuda"):
        model = Mock()
        model.model.device = device
        model.transcribe.side_effect = [(iter(items), SimpleNamespace(language="hi")) for items in passes]
        lang, segments, retried = transcribe_robust(model, "audio.mp3", "hi")
        self.assertEqual(lang, "hi")
        self.assertEqual(retried, len(passes) == 2)
        self.assertEqual([call.kwargs["vad_filter"] for call in model.transcribe.call_args_list],
                         [True, False][:len(passes)])
        for call in model.transcribe.call_args_list:
            self.assertEqual(call.kwargs["language"], "hi")
            self.assertFalse(call.kwargs["condition_on_previous_text"])
        return [part["text"] for part in segments]

    def test_normal_voice_runs_once(self):
        self.assertEqual(self.run_passes([segment(" नमस्ते ")]), ["नमस्ते"])

    def test_retries_music_once_and_rejects_uncertain_segments(self):
        actual = self.run_passes([segment("♪ ♫"), segment(" ")],
                                 [segment("गीत"), segment("noise", 0.96)])
        self.assertEqual(actual, ["गीत"])

    def test_empty_retry_stays_empty(self):
        self.assertEqual(self.run_passes([], [segment("♫"), segment("noise", 0.99)]), [])

    def test_retry_drops_music_hallucination(self):
        # Seen live on a song: the no-filter pass returned "Thank you." three times.
        self.assertEqual(self.run_passes([], [segment("Thank you."), segment("Thank you."), segment("Thank you.")]), [])

    def test_retry_drops_a_looped_phrase(self):
        self.assertEqual(self.run_passes([], [segment("I'm a child, I'm a child, I'm a child, I'm a child")]), [])

    def test_cpu_skips_the_slow_retry(self):
        # On a CPU the no-filter pass took minutes for a one-minute song, so it is skipped.
        self.assertEqual(self.run_passes([segment("♪")], device="cpu"), [])


if __name__ == "__main__":
    unittest.main()
