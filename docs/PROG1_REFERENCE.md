# PROG1 location on the reference Mirror V1.1

These are photographs of the owner's **BOE Mirror V1.1 EVT rev A08**, used with panel `DV430FHM-NN6`. On December 11, 2026 the owner confirmed that the round and square pads inside the white rectangle beside **L2 / C163** are the exact two pads to which the recovery wires were soldered. The subsequent successful ROM/RAM recovery and installation are recorded in the [installation reconstruction](INSTALLATION_RECONSTRUCTION.md).

## Find the footprint

The wider photograph shows the footprint next to **L2 / C163**, close to **U4** and the black connector along the board edge. Rotate your view to match the component labels rather than relying on left/right position alone.

<img src="images/prog1-location.jpg" width="600" alt="Owner's Mirror logic board showing the two-pad white rectangle beside L2 and C163, near U4 and the edge connector">

The close-up shows the same footprint: **one round pad and one square pad inside a single white rectangle**. The lettering beneath it is partly obscured, so the identification rests on the board context and the owner's confirmation, not a newly inferred pinout.

<img src="images/prog1-detail.png" width="570" alt="Close-up of the owner-confirmed recovery footprint: a round pad and square pad inside the white rectangle next to L2 and C163">

## Connection used on this unit

Disconnect **both wall power and USB** before soldering, joining, separating or insulating the wires. Work on the identified logic-board pads, away from the exposed mains power-supply board. If your board or footprint differs, stop and identify it before making connections.

The owner attached one insulated wire to each of these two pads. The loose ends form a removable bridge:

| Startup mode | Wire ends before applying power | Expected result |
| --- | --- | --- |
| ROM recovery | Join the two ends together and insulate the joint from other metal | Native Windows UUU enumerates `MX8MM`, `SDP`, `1fc9:0134`; the display can remain dark |
| Normal stock-bootloader/Linux startup | Separate the two ends and insulate each end individually | Boot from the configured internal storage; no new RAM payload is required |

The recorded sequence was: disconnect wall power and USB, set the bridge state, reconnect USB, then reconnect wall power. The bridge stayed closed during the initial recovery/backup stage. It was opened before testing the persistent stock-U-Boot environment and before booting Linux.

This is a bridge between the pair, **not a UART connection or an external power input**. No UART/JTAG adapter was used in the recorded installation. The photos do not establish voltage, signal names, resistor requirements on other revisions, solder temperature, or a measured electrical pinout. No wire-attached photograph was retained.

Use the [enumeration-only preparation check](INSTALL_PREPARATION.md#obtain-uuu-and-inspect-recovery-identity) before sending anything to the device. If the expected recovery identity is absent, do not try adjacent pads. Enumeration alone is not a backup or evidence that a payload is compatible. Continue with the staged [stock-to-Linux guide](STOCK_TO_LINUX.md).

Image provenance and exact publication hashes are recorded in [HARDWARE_PROVENANCE.json](images/HARDWARE_PROVENANCE.json). These are existing photographic derivatives of the supplied image, not generated diagrams.
