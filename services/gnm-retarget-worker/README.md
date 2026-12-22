# GNM Body v4 retarget worker

This CPU-side Python 3.12 service is separate from StreamTalk's Python 3.9,
PyTorch 2.0, CUDA 11.8 inference environment. It consumes the raw 55-joint
SMPL-X JSON from the StreamTalk worker and emits a 64-control-joint GNM Body v4
sequence plus a provenance-bearing retarget profile.

Build and run:

    docker build -t moyo/gnm-retarget-worker:research .
    docker run --rm -p 8081:8081
      -e NATALIE_MOTION_RESEARCH_ENABLED=true
      -e NATALIE_MOTION_USE_MODE=research
      -e GNM_SAFETY_CALIBRATION_PATH=/calibration/motion_axis_calibration.json
      -e GNM_BODY_V4_GLB=/assets/natalie_gnm_body_v4.glb
      -v /path/to/calibration:/calibration:ro
      -v /path/to/natalie-export:/assets:ro
      moyo/gnm-retarget-worker:research

The GNM Body v4 model is Apache-2.0 and is loaded from Google's pinned
upstream commit 69a73d4e70c0daacdb2af9e71cc8e52260868781. StreamTalk and SMPL-X
rights remain research-only.

The adapter maps semantic body joints, eyes, and all 15 three-segment SMPL-X
finger chains into GNM's 64 control joints. GNM adds a fourth terminal control
per finger; those ten terminal joints are explicitly neutral, never guessed
or copied from an adjacent joint.

For each mapped joint, source local rotation is converted to GNM bone-aligned
coordinates using the target model's actual bone_aligned_template_joint_orientations:

    R_gnm_bone = B.T @ R_smplx_local @ B

The 64 target names/order come from the loaded GNM model. Unknown or changed
names fail closed. Root translation is retained in meters with the explicit
SMPL-X Y-up to GNM Y-up identity basis.

The output profile sets safetySemanticsVerified=false unless the supplied
calibration JSON has verified=true and its glbSha256 matches the exact mounted
GNM GLB. The initial pitch axis/sign are placeholders until the Blender axis
tests have been visually reviewed and approved. TypeScript refuses unverified
profiles. No environment flag can bypass this gate.
