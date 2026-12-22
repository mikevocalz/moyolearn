import unittest
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import numpy as np
from scipy.spatial.transform import Rotation
from retarget_streamtalk_to_gnm import STREAMTALK_JOINTS, load_safety_calibration, retarget_payload, retarget_rotations, target_to_source_map, validate_motion_manifest

TARGETS = [
    "hips", "spine_1", "spine_2", "spine_3", "neck", "head", "left_eye", "right_eye",
    "left_shoulder", "left_arm", "left_elbow", "left_hand",
    "left_hand_thumb_1", "left_hand_thumb_2", "left_hand_thumb_3", "left_hand_thumb_4",
    "left_hand_index_1", "left_hand_index_2", "left_hand_index_3", "left_hand_index_4",
    "left_hand_middle_1", "left_hand_middle_2", "left_hand_middle_3", "left_hand_middle_4",
    "left_hand_ring_1", "left_hand_ring_2", "left_hand_ring_3", "left_hand_ring_4",
    "left_hand_pinky_1", "left_hand_pinky_2", "left_hand_pinky_3", "left_hand_pinky_4",
    "right_shoulder", "right_arm", "right_elbow", "right_hand",
    "right_hand_thumb_1", "right_hand_thumb_2", "right_hand_thumb_3", "right_hand_thumb_4",
    "right_hand_index_1", "right_hand_index_2", "right_hand_index_3", "right_hand_index_4",
    "right_hand_middle_1", "right_hand_middle_2", "right_hand_middle_3", "right_hand_middle_4",
    "right_hand_ring_1", "right_hand_ring_2", "right_hand_ring_3", "right_hand_ring_4",
    "right_hand_pinky_1", "right_hand_pinky_2", "right_hand_pinky_3", "right_hand_pinky_4",
    "left_leg", "left_knee", "left_foot", "left_toe_base",
    "right_leg", "right_knee", "right_foot", "right_toe_base",
]

def motion_manifest():
    return {
        "schemaVersion": 1,
        "version": "4.0",
        "variant": "BODY",
        "rotationFrame": "BONE_ALIGNED",
        "coordinateFrame": "gltf-y-up",
        "rootTranslationUnits": "meters",
        "rootJointName": "hips",
        "identityDim": 352,
        "expressionDim": 383,
        "glbSha256": "a" * 64,
        "controlJointNames": TARGETS,
        "deformationBoneNames": TARGETS + ["deform_" + str(i) for i in range(24)],
        "boneAlignedTemplateJointOrientations": np.tile(np.eye(3), (64, 1, 1)).tolist(),
    }

class RetargetTests(unittest.TestCase):
    def test_mapping_covers_exactly_64_targets_and_neutralizes_terminal_phalanges(self):
        mapping = target_to_source_map(TARGETS)
        self.assertEqual(len(mapping), 64)
        self.assertIsNone(mapping[TARGETS.index("left_hand_index_4")])
        self.assertEqual(mapping[TARGETS.index("left_hand_index_3")], "left_index3")

    def test_rejects_target_joint_order_drift(self):
        with self.assertRaisesRegex(ValueError, "joint manifest mismatch"):
            target_to_source_map(TARGETS[:-1] + ["unknown_joint"])

    def test_identity_basis_preserves_axis_angle_and_outputs_64_joints(self):
        source = np.zeros((2, 55, 3), dtype=np.float32)
        source[:, STREAMTALK_JOINTS.index("left_shoulder"), 0] = 0.2
        result = retarget_rotations(source, list(STREAMTALK_JOINTS), TARGETS, np.tile(np.eye(3), (64, 1, 1)))
        self.assertEqual(result.shape, (2, 64, 3))
        self.assertAlmostEqual(float(result[0, TARGETS.index("left_arm"), 0]), 0.2, places=5)
        self.assertTrue(np.allclose(result[:, TARGETS.index("left_hand_index_4"), :], 0))

    def test_conjugates_rotation_into_bone_aligned_basis(self):
        source = np.zeros((1, 55, 3), dtype=np.float32)
        source[:, STREAMTALK_JOINTS.index("left_shoulder"), :] = [0.3, 0.0, 0.0]
        basis = Rotation.from_euler("y", 90, degrees=True).as_matrix()
        orientations = np.tile(np.eye(3), (64, 1, 1))
        orientations[TARGETS.index("left_arm")] = basis
        result = retarget_rotations(source, list(STREAMTALK_JOINTS), TARGETS, orientations)
        expected = basis.T @ Rotation.from_rotvec([0.3, 0, 0]).as_matrix() @ basis
        actual = Rotation.from_rotvec(result[0, TARGETS.index("left_arm")]).as_matrix()
        self.assertTrue(np.allclose(actual, expected, atol=1e-5))

    def test_propagates_parent_global_rotation_to_child_control(self):
        source = np.zeros((1, 55, 3), dtype=np.float32)
        source[:, STREAMTALK_JOINTS.index("spine3"), 0] = 0.3
        result = retarget_rotations(source, list(STREAMTALK_JOINTS), TARGETS, np.tile(np.eye(3), (64, 1, 1)))
        self.assertAlmostEqual(float(result[0, TARGETS.index("left_arm"), 0]), 0.3, places=5)
        self.assertAlmostEqual(float(result[0, TARGETS.index("right_arm"), 0]), 0.3, places=5)

    def test_full_payload_returns_research_only_unverified_gnm_profile(self):
        raw = {
            "schemaVersion": 1,
            "sourceId": "streamtalk",
            "modelVersion": "streamtalk@fixture",
            "licenseMode": "research",
            "track": {
                "fps": 30,
                "rotationFrame": "SMPLX_LOCAL",
                "coordinateFrame": "smplx-y-up",
                "rotationUnit": "radians",
                "joints": list(STREAMTALK_JOINTS),
                "frames": np.zeros((2, 55, 3), dtype=np.float32).tolist(),
            },
            "rootTranslations": [[0, 0, 0], [0, 0, 0]],
            "provenance": {"checkpointSha256": "fixture"},
        }
        result = retarget_payload(raw, motion_manifest())
        self.assertEqual(result["sequence"]["track"]["fps"], 30)
        self.assertEqual(len(result["sequence"]["track"]["joints"]), 64)
        self.assertEqual(len(result["sequence"]["track"]["frames"]), 2)
        self.assertFalse(result["profile"]["safetySemanticsVerified"])
        self.assertIsNone(result["profile"]["targetGlbSha256"])
        self.assertEqual(result["retarget"]["targetRotationFrame"], "GNM_BONE_ALIGNED")

    def test_motion_manifest_is_bound_to_exact_glb_hash(self):
        with TemporaryDirectory() as directory:
            glb = Path(directory) / "natalie.glb"
            glb.write_bytes(b"natalie-glb")
            manifest = motion_manifest()
            manifest["glbSha256"] = hashlib.sha256(b"natalie-glb").hexdigest()
            names, orientations = validate_motion_manifest(manifest, glb)
            self.assertEqual(names, TARGETS)
            self.assertEqual(orientations.shape, (64, 3, 3))
            manifest["glbSha256"] = "0" * 64
            with self.assertRaisesRegex(ValueError, "does not match"):
                validate_motion_manifest(manifest, glb)

    def test_safety_calibration_requires_review_and_exact_glb_hash(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            glb = root / "natalie.glb"
            calibration_file = root / "motion_axis_calibration.json"
            glb.write_bytes(b"fixture-glb")
            digest = hashlib.sha256(b"fixture-glb").hexdigest()
            calibration = {
                "schemaVersion": 1,
                "rotationFrame": "BONE_ALIGNED",
                "verified": True,
                "reviewedBy": "reviewer",
                "glbSha256": digest,
                "jointPitch": {
                    name: {"axis": 0, "sign": 1}
                    for name in ("spine_1", "spine_2", "spine_3", "left_shoulder", "right_shoulder")
                },
            }
            calibration_file.write_text(json.dumps(calibration), encoding="utf-8")
            verified = load_safety_calibration(calibration_file, glb)
            self.assertTrue(verified["verified"])
            self.assertEqual(verified["glbSha256"], digest)
            glb.write_bytes(b"different-glb")
            mismatch = load_safety_calibration(calibration_file, glb)
            self.assertFalse(mismatch["verified"])

    def test_full_payload_rejects_nonresearch_license_mode(self):
        raw = {"schemaVersion": 1, "sourceId": "streamtalk", "licenseMode": "commercial"}
        with self.assertRaisesRegex(ValueError, "research-only"):
            retarget_payload(raw, motion_manifest())

    def test_rejects_wrong_source_joint_order(self):
        source = np.zeros((1, 55, 3), dtype=np.float32)
        wrong = list(STREAMTALK_JOINTS)
        wrong[0], wrong[1] = wrong[1], wrong[0]
        with self.assertRaisesRegex(ValueError, "joint order differs"):
            retarget_rotations(source, wrong, TARGETS, np.tile(np.eye(3), (64, 1, 1)))

if __name__ == "__main__":
    unittest.main()
