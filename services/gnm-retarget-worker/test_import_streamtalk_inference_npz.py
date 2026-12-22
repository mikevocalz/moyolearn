import tempfile
import unittest
from pathlib import Path

import numpy as np

from import_streamtalk_inference_npz import convert_npz, SMPLX_JOINTS


class StreamTalkInferenceNPZTests(unittest.TestCase):
    def write_fixture(self, directory: Path, poses=None, model="smplx2020"):
        path = directory / "res_fixture.npz"
        if poses is None:
            poses = np.zeros((2, 165), dtype=np.float32)
        np.savez(
            path,
            poses=poses,
            trans=np.zeros((2, 3), dtype=np.float32),
            mocap_frame_rate=np.asarray(30, dtype=np.int32),
            model=np.asarray(model),
        )
        return path

    def test_preserves_published_local_pose_and_exact_joint_order(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            poses = np.zeros((2, 165), dtype=np.float32)
            poses[0, SMPLX_JOINTS.index("spine3") * 3] = 0.3
            path = self.write_fixture(root, poses)
            payload = convert_npz(path, "streamtalk-e0946-cfg3", "speaker2")
            track = payload["track"]
            self.assertEqual(track["rotationFrame"], "SMPLX_LOCAL")
            self.assertEqual(track["coordinateFrame"], "smplx-y-up")
            self.assertEqual(track["joints"], list(SMPLX_JOINTS))
            self.assertAlmostEqual(track["frames"][0][SMPLX_JOINTS.index("spine3") * 3], 0.3, places=5)
            self.assertAlmostEqual(track["frames"][0][SMPLX_JOINTS.index("left_shoulder") * 3], 0.0, places=5)
            self.assertEqual(payload["licenseMode"], "research")
            self.assertEqual(payload["provenance"]["sourceRotationFrame"], "SMPLX_LOCAL")
            self.assertEqual(len(payload["rootTranslations"]), 2)

    def test_rejects_non_smplx2020_model(self):
        with tempfile.TemporaryDirectory() as directory:
            path = self.write_fixture(Path(directory), model="smplx2019")
            with self.assertRaisesRegex(ValueError, "expected smplx2020"):
                convert_npz(path, "fixture", "fixture")

    def test_rejects_bad_pose_shape(self):
        with tempfile.TemporaryDirectory() as directory:
            path = self.write_fixture(Path(directory), poses=np.zeros((2, 150), dtype=np.float32))
            with self.assertRaisesRegex(ValueError, "shape"):
                convert_npz(path, "fixture", "fixture")


if __name__ == "__main__":
    unittest.main()
