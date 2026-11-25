---
title: LEMAC-1G Ethernet MAC IP Specification
---

# LEMAC-1G Ethernet MAC IP Specification

| Item | Detail |
|---|---|
| **Document** | LEMAC-SPEC-001 |
| **Revision** | 1.2 (draft for review) |
| **Date** | 17 November 2026 |
| **Owner** | Digital IP team |
| **Applies to** | LEMAC-1G RTL release 1.0 |

> **Note**
> This is an example document. It shows what a technical specification can look like in Lore: tables, diagrams, maths, code, timing diagrams and schedules, all in plain Markdown that lives in a git repository. The LEMAC-1G core is fictional, and the figures for area, power and timing are illustrative, not measured.

## 1. Introduction

### 1.1 Purpose and scope

LEMAC-1G is a synthesisable Ethernet media access controller (MAC) for 10, 100 and 1000 Mb/s links. It connects a host system to an Ethernet PHY. On the host side it offers two AXI4-Stream ports for frame data and an APB slave port for registers. On the PHY side it offers GMII/MII or RGMII, and an MDIO master for managing the PHY.[^axi] The register bus follows AMBA APB.[^apb]

This document specifies what the core does, how its interfaces behave, and how it is programmed. It is written for three readers:

- **SoC integrators**, who need the interfaces, parameters, clocks and resets (chapters 2 and 4);
- **Software engineers**, who need the register map and the programming sequences (chapters 5 and 6);
- **Verification and implementation engineers**, who need the requirements, the test plan and the constraints (chapters 8 and 9).

### 1.2 Features

- Full-duplex operation at 10, 100 and 1000 Mb/s. Half-duplex operation is not supported (see [section 1.3](#13-out-of-scope)).
- GMII/MII or RGMII to the PHY, chosen at synthesis time by a parameter.
- 64-bit AXI4-Stream host interfaces with byte enables, and no back-pressure on the receive side.
- Automatic preamble, start-of-frame delimiter, padding and FCS insertion on transmit; FCS checking, and optional stripping, on receive.
- IEEE 802.3x flow control: the core honours received PAUSE frames and can send them when its receive FIFO fills.[^8023]
- Unicast, broadcast and multicast address filtering, with a 64-entry multicast hash table.
- 32-bit statistics counters for all frame events, and a maskable interrupt.
- MDIO master (clause 22) with a programmable clock divider.
- 8 KiB transmit and receive FIFOs, configurable from 4 KiB to 64 KiB.

### 1.3 Out of scope

~~Half-duplex operation with CSMA/CD~~ and the following are not part of this release:

1. IEEE 1588 time stamping;
2. 802.1Q VLAN tag insertion and removal (tagged frames pass through unchanged);
3. Jumbo frames above 1518 bytes (2000 bytes is the hard limit, see `REQ-RX-006`);
4. Energy-efficient Ethernet (802.3az).

### 1.4 Conventions

Signal names are written in `monospace`. Active-low signals end in `_n`. Numbers are decimal unless they start with `0x` (hexadecimal) or `0b` (binary). Bit ranges are written `[msb:lsb]`.

Requirements are written with "shall" and carry an identifier such as `REQ-TX-004`. Every requirement is verified by at least one test (see [section 8.4](#84-requirements-and-traceability)).

> **Warning**
> A paragraph that starts with this label describes behaviour that is easy to get wrong. Read it before you integrate the core.

| Abbreviation | Meaning |
|---|---|
| <abbr title="Media access controller">MAC</abbr> | The data-link layer block specified here |
| <abbr title="Frame check sequence">FCS</abbr> | The 32-bit CRC at the end of every frame |
| <abbr title="Inter-frame gap">IFG</abbr> | The idle time between frames, at least 96 bit times |
| <abbr title="Start-of-frame delimiter">SFD</abbr> | The byte `0xD5` that ends the preamble |
| <abbr title="Clock domain crossing">CDC</abbr> | A signal that passes between unrelated clocks |
| <abbr title="Gate equivalent">GE</abbr> | The area of one two-input NAND gate |

## 2. Architecture

### 2.1 Block diagram

The core is split into a transmit path, a receive path and a control block. Frames never pass through the control block: it only configures the datapaths, counts events and raises interrupts.

```mermaid
flowchart TB
  subgraph TX["Transmit path"]
    direction LR
    TXS["TX stream<br/>AXI4-Stream"] --> TXF["TX FIFO<br/>8 KiB"] --> TXE["TX engine<br/>pad, FCS, IFG"]
  end
  PHY["PHY interface: GMII or RGMII"]
  subgraph RX["Receive path"]
    direction LR
    RXE["RX engine<br/>FCS check, filter"] --> RXF["RX FIFO<br/>8 KiB"] --> RXS["RX stream<br/>AXI4-Stream"]
  end
  CTRL["Control: registers, statistics,<br/>flow control, MDIO master"]
  TX --> PHY --> RX
  CTRL -.-> TX
  CTRL -.-> RX
  APB["APB slave"] <--> CTRL
  CTRL --> IRQ["irq"]
  CTRL --> MDIO["MDC / MDIO"]
```

*Figure 2.1: LEMAC-1G block diagram. Solid arrows carry frames; dotted arrows carry control and status. Only one of the two PHY interfaces is built, chosen by the `PHY_IF` parameter.*

### 2.2 Interfaces

| Interface | Direction | Width | Protocol | Clock |
|---|---|---|---|---|
| `s_axis_tx_*` | in | 64 data, 8 keep | AXI4-Stream, with `tready` | `clk_host` |
| `m_axis_rx_*` | out | 64 data, 8 keep | AXI4-Stream, no `tready` | `clk_host` |
| `s_apb_*` | in | 12 address, 32 data | AMBA APB 3 | `clk_host` |
| `gmii_*` / `rgmii_*` | in and out | 8 or 4 data | GMII, MII or RGMII | `gtx_clk`, `rx_clk` |
| `mdc`, `mdio_*` | out, in and out | 1 | IEEE 802.3 clause 22 | derived from `clk_host` |
| `irq` | out | 1 | level, active high | `clk_host` |

### 2.3 Clocks and resets

The core has three unrelated clock domains. All crossings go through asynchronous FIFOs or two-flop synchronisers (see [section 9.2](#92-clock-domain-crossings)).

| Clock | Frequency | Source | Used by |
|---|---|---|---|
| `clk_host` | 100 to 250 MHz | SoC | host streams, APB, registers, statistics |
| `gtx_clk` | 125 MHz (1000), 25 MHz (100), 2.5 MHz (10) | SoC or PHY | transmit engine, PHY transmit interface |
| `rx_clk` | 125, 25 or 2.5 MHz | recovered by the PHY | receive engine, PHY receive interface |

Each domain has its own reset. Reset may be asserted at any time but is released synchronously (see the timing in [section 4.5](#45-reset-sequence)).

> **Warning**
> `rst_n` must stay low until all three clocks are running and stable. The core does not check for this. Releasing reset on a stopped clock leaves that domain in an undefined state.

### 2.4 Parameters

| Parameter | Values | Default | Meaning |
|---|---|---|---|
| `PHY_IF` | `"GMII"`, `"RGMII"` | `"RGMII"` | Which PHY interface is built |
| `DATA_WIDTH` | 64 | 64 | Host stream width; other widths are reserved |
| `FIFO_BYTES` | 4096 to 65536 | 8192 | Depth of each FIFO, in bytes (a power of two) |
| `STAT_WIDTH` | 32, 64 | 32 | Width of the statistics counters |
| `HASH_EN` | 0, 1 | 1 | Include the multicast hash filter |

```systemverilog
module lemac_top #(
  parameter string PHY_IF     = "RGMII",
  parameter int    DATA_WIDTH = 64,
  parameter int    FIFO_BYTES = 8192,
  parameter int    STAT_WIDTH = 32,
  parameter bit    HASH_EN    = 1'b1
) (
  input  logic                    clk_host,
  input  logic                    rst_n,
  // transmit stream
  input  logic [DATA_WIDTH-1:0]   s_axis_tx_tdata,
  input  logic [DATA_WIDTH/8-1:0] s_axis_tx_tkeep,
  input  logic                    s_axis_tx_tvalid,
  input  logic                    s_axis_tx_tlast,
  output logic                    s_axis_tx_tready,
  // receive stream (no tready)
  output logic [DATA_WIDTH-1:0]   m_axis_rx_tdata,
  output logic [DATA_WIDTH/8-1:0] m_axis_rx_tkeep,
  output logic                    m_axis_rx_tvalid,
  output logic                    m_axis_rx_tlast,
  output logic                    m_axis_rx_tuser,  // bad frame
  // register bus, PHY interface and interrupt omitted here
  output logic                    irq
);
```

## 3. Functional description

### 3.1 Frame format

The core handles standard Ethernet frames.[^8023] On the transmit side the host supplies the frame from destination address to the end of the payload; the core adds the preamble, SFD, padding and FCS. On the receive side the core removes the preamble and SFD, and can strip the FCS.

```mermaid
packet-beta
title Ethernet frame header, 32 bits per row, after the preamble and SFD
0-31: "Destination address [47:16]"
32-47: "Destination address [15:0]"
48-63: "Source address [47:32]"
64-95: "Source address [31:0]"
96-111: "EtherType or length"
112-127: "Payload ..."
```

*Figure 3.1: The first sixteen bytes of a frame on the host stream. The payload (46 to 1500 bytes) follows, and then the four-byte FCS.*

| Field | Size | Notes |
|---|---|---|
| Preamble | 7 bytes | `0x55` each; added and removed by the core |
| SFD | 1 byte | `0xD5`; added and removed by the core |
| Destination and source address | 6 + 6 bytes | MAC addresses, most significant byte first |
| EtherType or length | 2 bytes | A value of 1536 or more is a type |
| Payload | 46 to 1500 bytes | Shorter payloads are padded on transmit |
| FCS | 4 bytes | CRC-32 (see [appendix A](#appendix-a-crc-32)) |

The frame sizes follow from the fields:

$$
L_{min} = 6 + 6 + 2 + 46 + 4 = 64\ \text{bytes}, \qquad L_{max} = 6 + 6 + 2 + 1500 + 4 = 1518\ \text{bytes}
$$

### 3.2 Transmit path

The transmit engine takes a frame from the TX FIFO as soon as the whole frame is stored there, so a frame never starts on the wire and then runs dry (`REQ-TX-001`). It then walks through the states below.

```mermaid
stateDiagram-v2
  [*] --> IDLE
  IDLE --> PREAMBLE: frame ready
  PREAMBLE --> DATA: 0x55 x 7 and 0xD5 sent
  DATA --> FCS: last byte
  DATA --> PAD: last byte, under 60
  PAD --> FCS: 60 bytes reached
  DATA --> ABORT: FIFO underrun
  FCS --> IFG: 4 bytes sent
  ABORT --> IFG: tx_er set
  IFG --> IDLE: 12 byte times
```

*Figure 3.2: Transmit engine states. `PREAMBLE` sends the seven preamble bytes and the SFD. The engine stays in `IDLE` while flow control is holding it.*

**Padding.** A frame shorter than 60 bytes before the FCS is padded with zeros up to 60 bytes, so that the frame with its FCS is at least 64 bytes (`REQ-TX-004`). Padding can be turned off with `MAC_CTRL.PAD_EN` if the host pads its own frames.

**FCS.** The core computes the CRC-32 over all bytes from the destination address to the end of the padding, and appends it least significant byte first (`REQ-TX-005`).

**Inter-frame gap.** At least 96 bit times separate two frames. At 1 Gb/s that is 96 ns.

**Rate.** The line rate sets the number of frames per second. With the preamble, SFD and IFG counted, a frame of $L$ bytes occupies $L + 20$ byte times on the wire:

$$
R_{frame} = \frac{R_{line}}{8\,(L + 8 + 12)}
$$

At 1 Gb/s the smallest frame ($L = 64$) gives $R_{frame} = 10^9 / (8 \times 84) \approx 1\,488\,095$ frames per second, and the largest ($L = 1518$) gives about $81\,274$ frames per second.

> **Note**
> The host must be able to supply 1.49 million frames per second to keep the link full with minimum-size frames. The 64-bit stream at 125 MHz has headroom for this; a slower `clk_host` may not.

### 3.3 Receive path

The receive engine looks for the preamble and SFD in the PHY data, checks the destination address against the filters, checks the FCS, and writes the frame into the RX FIFO. A frame with a bad FCS is not dropped: it is passed on with `tuser` high on its last beat, so that software can decide what to do with it (`REQ-RX-003`).

```mermaid
stateDiagram-v2
  [*] --> WAIT
  WAIT --> SFD: rx_dv and 0x55
  SFD --> DATA: 0xD5 seen
  SFD --> WAIT: bad preamble
  DATA --> CHECK: rx_dv falls
  DATA --> WAIT: filter reject
  CHECK --> WAIT: frame written, flagged if the FCS is bad
```

*Figure 3.3: Receive engine states.*

| Event | Condition | What the core does | Counter |
|---|---|---|---|
| Runt | frame shorter than 64 bytes | discards it | `RX_RUNT` |
| Oversize | frame longer than 2000 bytes | truncates it and flags it | `RX_OVERSIZE` |
| FCS error | CRC does not match | passes it on with `tuser` | `RX_FCS_ERR` |
| Filter miss | address does not match | discards it | `RX_DROPPED` |
| FIFO overflow | RX FIFO full | discards the frame being written | `RX_OVERFLOW` |

**Address filtering.** A frame is accepted if its destination address is the core's own address, or the broadcast address and `ACCEPT_BCAST` is set, or a multicast address whose hash bit is set in the hash table (or `ACCEPT_MCAST_ALL` is set), or if `PROMISC` is set.

### 3.4 Flow control

When `MAC_CTRL.FLOW_CTRL_EN` is set, the core takes part in IEEE 802.3x flow control.[^8023]

```mermaid
sequenceDiagram
  participant P as Link partner
  participant RX as RX engine
  participant FC as Flow control
  participant TX as TX engine
  P->>RX: PAUSE frame, 16 quanta
  RX->>FC: pause request (16)
  FC->>TX: hold
  Note over TX: finishes the frame in progress, then waits
  Note over FC: counts 16 x 512 bit times
  FC->>TX: release
  TX->>P: transmission resumes
```

*Figure 3.4: The core obeys a received PAUSE frame.*

A pause quantum is 512 bit times, so the pause time for $N$ quanta at line rate $R$ is

$$
t_{pause} = \frac{512\,N}{R}
$$

| Speed | One quantum | Longest pause (65535 quanta) |
|---|---|---|
| 10 Mb/s | 51.2 µs | 3.36 s |
| 100 Mb/s | 5.12 µs | 336 ms |
| 1000 Mb/s | 512 ns | 33.6 ms |

In the other direction, the core sends a PAUSE frame with the quanta value in `PAUSE_CTRL.TX_QUANTA` when the RX FIFO fill level reaches the XOFF level, and a PAUSE frame with zero quanta when it drops to the XON level. The XOFF level must leave room for everything that can still arrive after the PAUSE frame is sent: one maximum-size frame already in flight, the PAUSE frame itself, and the response time of the link.

$$
T_{xoff} = D - \left( L_{max} + L_{pause} + R\,t_{resp} \right) \approx 8192 - 2048 = 6144\ \text{bytes}
$$

with $D = 8192$ bytes of FIFO, a response budget of about 1 µs of cable and PHY delay in each direction, and the sum in the brackets rounded up to 2048 bytes. The reset values in `FIFO_THRESH` follow from this.

### 3.5 Statistics and interrupts

The core counts the events in the table below. The counters are read-only and saturate instead of wrapping. They are cleared when read if `STAT_CTRL.CLR_ON_RD` is set.

| Counter | Counts |
|---|---|
| `TX_FRAMES`, `TX_BYTES` | frames and bytes sent, without preamble, SFD or IFG |
| `TX_PAUSE` | PAUSE frames sent |
| `RX_FRAMES`, `RX_BYTES` | good frames and bytes received |
| `RX_FCS_ERR`, `RX_RUNT`, `RX_OVERSIZE` | bad frames, by kind |
| `RX_DROPPED` | frames rejected by the address filter |
| `RX_OVERFLOW` | frames lost because the RX FIFO was full |
| `RX_PAUSE` | PAUSE frames received |

`irq` is high while any bit is set in both `INT_STATUS` and `INT_ENABLE`. Interrupt bits are cleared by writing 1 to them.

### 3.6 Management interface

The MDIO master reads and writes the PHY registers with the 64-bit frame of IEEE 802.3 clause 22. Software starts a transaction by writing `MDIO_CTRL`, and the `BUSY` bit stays high until the frame has been sent and, for a read, the 16 data bits have arrived in `MDIO_DATA`. The timing of a read is in [section 4.4](#44-mdio-management-interface).

## 4. Interface timing

All timing diagrams show the signals as seen at the core's pins. A new value appears just after the rising clock edge; the transfer happens at the next edge, and is marked with a dot.

### 4.1 Host stream interfaces

**Transmit.** The source drives `tvalid`, `tdata`, `tkeep` and `tlast`; the core drives `tready`. A beat is transferred on a rising edge where both `tvalid` and `tready` are high. Once `tvalid` is high, the source shall keep `tvalid`, `tdata`, `tkeep` and `tlast` unchanged until the beat is transferred (`REQ-TX-002`).

```timing
title: Transmit stream
numbers: true
grid: full
signals:
  - { name: clk, clock: rising }
  - { name: tvalid, type: control, wave: "0 1 1 1 1 1 1 1 0 0" }
  - { name: tready, type: control, wave: "1 1 1 0 0 1 1 1 1 1" }
  - { name: "tdata[63:0]", type: data, wave: "z [D0] [D1] [D2] . . [D3] [D4] z ." }
  - { name: "tkeep[7:0]", type: data, wave: "z [FF] . . . . . [0F] z ." }
  - { name: tlast, type: control, wave: "0 0 0 0 0 0 0 1 0 0" }
regions:
  - { from: 3, to: 5, text: "tready low: D2 is held", color: butter }
  - { from: 7, to: 8, text: "last beat, 4 bytes valid", color: sky }
marks: [clk@2, clk@3, clk@6, clk@7, clk@8]
legend:
  - { mark: true, text: "transfer: tvalid and tready both high at the rising edge" }
style: { tick-width: 78 }
```

*Figure 4.1: Transmit stream. Beat D2 waits for two cycles while `tready` is low. The last beat, D4, has `tlast` high and `tkeep` of `0x0F`, so only its low four bytes belong to the frame.*

The rule can be checked in simulation with two assertions:

```systemverilog
// A beat that is offered and not accepted must be offered again, unchanged.
assert property (@(posedge clk_host) disable iff (!rst_n)
  s_axis_tx_tvalid && !s_axis_tx_tready
  |=> s_axis_tx_tvalid && $stable(s_axis_tx_tdata) && $stable(s_axis_tx_tkeep) && $stable(s_axis_tx_tlast));

// tkeep may only have gaps on the last beat.
assert property (@(posedge clk_host) disable iff (!rst_n)
  s_axis_tx_tvalid && !s_axis_tx_tlast |-> s_axis_tx_tkeep == '1);
```

**Receive.** The receive stream has no `tready`, because the PHY cannot be stopped. The sink shall accept every beat (`REQ-RX-004`). The core marks a frame that failed the FCS check by driving `tuser` high together with `tlast`, and it pulses `rx_stat_vld` with a status code in the cycle after the last beat.

```timing
title: Receive stream
numbers: true
grid: full
signals:
  - { name: clk, clock: rising }
  - { name: rx_tvalid, type: control, wave: "0 1 1 1 0 1 1 1 1 0 0 0" }
  - { name: "rx_tdata[63:0]", type: data, wave: "z [D0] [D1] [D2] z [E0] [E1] [E2] [E3] z z z" }
  - { name: rx_tlast, type: control, wave: "0 0 0 1 0 0 0 0 1 0 0 0" }
  - { name: rx_tuser, type: fault, wave: "0 0 0 0 0 0 0 0 1 0 0 0" }
  - { name: rx_stat_vld, type: control, wave: "0 0 0 0 1 0 0 0 0 1 0 0" }
  - { name: "rx_stat", type: fault, wave: "z z z z [GOOD] . z z z [FCS_ERR] . z", color: sky }
regions:
  - { from: 1, to: 4, text: "frame 1: good", color: mint }
  - { from: 5, to: 9, text: "frame 2: ends with tuser = 1", color: rose }
legend:
  - { region: mint, text: good frame }
  - { region: rose, text: frame to be discarded by the sink }
style: { tick-width: 64, colors: { fault: rose } }
```

*Figure 4.2: Receive stream. The second frame has a bad FCS, so `tuser` is high on its last beat and the status code is `FCS_ERR`.*

> **Warning**
> A sink that cannot keep up will lose frames. The RX FIFO absorbs bursts of up to 8 KiB, and flow control (section 3.4) slows the link partner down, but there is nothing in the core that can hold a frame back once it is in the stream.

### 4.2 Register bus

The register bus is AMBA APB 3. A transfer has a SETUP cycle (`psel` high) and one or more ACCESS cycles (`penable` high) until `pready` is high. Register writes complete in one ACCESS cycle. Reads of the statistics counters add one wait state.

```timing
title: APB write
numbers: true
grid: full
signals:
  - { name: pclk, clock: rising }
  - { name: psel, type: control, wave: "0 1 1 1 0 0 0" }
  - { name: penable, type: control, wave: "0 0 1 1 0 0 0" }
  - { name: pwrite, type: control, wave: "0 1 1 1 0 0 0" }
  - { name: "paddr[11:0]", type: data, wave: "z [0x010] . . z z z" }
  - { name: "pwdata[31:0]", type: data, wave: "z [0x0000_0001] . . z z z" }
  - { name: pready, type: control, wave: "0 0 0 1 0 0 0" }
regions: ["1..2: SETUP", "2..3: ACCESS (wait)", "3..4: ACCESS (done)"]
marks: [pclk@4]
legend:
  - { mark: true, text: "transfer completes: psel, penable and pready all high" }
style: { tick-width: 96 }
```

*Figure 4.3: APB write.*

```timing
title: APB read
numbers: true
grid: full
signals:
  - { name: pclk, clock: rising }
  - { name: psel, type: control, wave: "0 1 1 1 0 0 0" }
  - { name: penable, type: control, wave: "0 0 1 1 0 0 0" }
  - { name: pwrite, type: control, wave: "0" }
  - { name: "paddr[11:0]", type: data, wave: "z [0x084] . . z z z" }
  - { name: "prdata[31:0]", type: data, wave: "z z z [0xA5A5_0001] z z z" }
  - { name: pready, type: control, wave: "0 0 0 1 0 0 0" }
regions: ["1..2: SETUP", "2..3: ACCESS (wait)", "3..4: ACCESS (done)"]
marks: [pclk@4]
legend:
  - { mark: true, text: "transfer completes: psel, penable and pready all high" }
style: { tick-width: 96 }
```

*Figure 4.4: APB read. `prdata` is only valid in the cycle where `pready` is high.*

| Parameter | Value |
|---|---|
| Maximum `pclk` (`clk_host`) | 250 MHz |
| Wait states, writes | 0 |
| Wait states, reads of counters | 1 |
| Wait states, other reads | 0 |
| `pslverr` | never asserted; reads of unmapped addresses return 0 |

### 4.3 PHY interfaces

**GMII.** At 1 Gb/s the transmit interface sends one byte per `gtx_clk` cycle. `tx_en` is high from the first preamble byte to the last FCS byte. After `tx_en` falls the core waits for the inter-frame gap before it starts the next frame. At 10 and 100 Mb/s the core uses the low four bits of `txd` (MII) and `tx_clk` runs at 2.5 or 25 MHz.

```timing
title: GMII transmit at 1 Gb/s
numbers: true
grid: full
signals:
  - { name: gtx_clk, clock: rising }
  - { name: tx_en, type: control, wave: "0 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 0 0 0 0" }
  - { name: tx_er, type: fault, wave: "0" }
  - { name: "txd[7:0]", type: data, wave: "z [55] [55] [55] [... x4] . [D5] [DA0] [DA1] [DA2] [payload ...] . [F0] [F1] [F2] [F3] z z z z" }
regions:
  - { from: 1, to: 6, text: "preamble: 7 x 0x55", color: butter }
  - { from: 6, to: 7, text: SFD, color: sky }
  - { from: 7, to: 16, text: "DA, SA, type/length, payload, FCS", color: mint }
  - { from: 16, to: 20, text: "IFG: 12 byte times", color: rose }
style: { tick-width: 46, colors: { fault: rose } }
```

*Figure 4.5: GMII transmit at 1 Gb/s. Seven preamble bytes of `0x55`, the SFD `0xD5`, the frame, and the IFG.*

**RGMII.** RGMII uses four data lines and carries a byte as two nibbles, one on each clock edge. The control line carries data valid on the rising edge and data valid XOR error on the falling edge. The receive clock is centred in the data eye by the PHY, so the core samples with whatever the pad delay gives it and needs these setup and hold times at its pins:

```timing
title: RGMII receive
header: One tick is half a clock cycle
grid: full
signals:
  - { name: rxc, wave: "1 0 1 0 1 0 1 0 1 0 1 0", type: clock }
  - { name: rx_ctl, type: control, phase: 0.5, wave: "z [DV] [DV^ER] [DV] [DV^ER] [DV] [DV^ER] [DV] [DV^ER] z z" }
  - { name: "rxd[3:0]", type: data, phase: 0.5, wave: "z [D0[3:0]] [D0[7:4]] [D1[3:0]] [D1[7:4]] [D2[3:0]] [D2[7:4]] [D3[3:0]] [D3[7:4]] z z" }
marks: [rxc@2, rxc@3, rxc@4, rxc@5, rxc@6, rxc@7, rxc@8, rxc@9]
arrows:
  - { from: "rxd[3:0]@1.5", to: "rxd[3:0]@2", kind: "<->", text: t_su, place: bottom }
  - { from: "rxd[3:0]@2", to: "rxd[3:0]@2.5", kind: "<->", text: t_h, place: bottom }
legend:
  - { mark: true, text: "sampling edge (rising: low nibble, falling: high nibble)" }
style: { tick-width: 66, colors: { clock: stone } }
```

*Figure 4.6: RGMII receive. The clock edge is in the middle of each nibble.*

| Parameter | Symbol | Minimum | Maximum |
|---|---|---|---|
| Data and control setup before the clock edge | t<sub>su</sub> | 1.0 ns | |
| Data and control hold after the clock edge | t<sub>h</sub> | 1.0 ns | |
| Clock period at 1000 Mb/s | T<sub>c</sub> | 7.2 ns | 8.8 ns |
| Clock duty cycle | | 45 % | 55 % |

### 4.4 MDIO management interface

An MDIO read is a frame of 64 bits, each sent on one cycle of `mdc`. The MAC drives the first 46 bits; at the turnaround the PHY takes over the line, and drives 16 data bits.

```timing
title: MDIO read frame
header: Not to scale. The preamble is 32 cycles.
grid: ticks
signals:
  - { name: "mdio (MAC drives)", type: data, wave: "[PRE: 32 x 1] . . . . . [ST] [OP] [PHYAD] . [REGAD] . z[released (Z)] . . . . . . . . . . . ." }
  - { name: "mdio (PHY drives)", type: data, wave: "z[released (Z)] . . . . . . . . . . . . [0] = . . . . . . . . .", data: ["DATA[15:0]"] }
regions:
  - { from: 0, to: 6, text: preamble, color: butter }
  - { from: 6, to: 8, text: "ST + OP", color: sky }
  - { from: 8, to: 12, text: addresses, color: mint }
  - { from: 12, to: 14, text: "TA: Z, 0", color: rose }
  - { from: 14, to: 24, text: read data, color: lilac }
style: { tick-width: 38 }
```

*Figure 4.7: MDIO read frame. The preamble is 32 ones, ST is `01` and OP is `10` for a read.*

| Parameter | Value |
|---|---|
| `mdc` frequency | `clk_host` / (2 x (`MDC_DIV` + 1)), at most 2.5 MHz |
| `mdio` setup before the `mdc` rising edge, PHY to MAC | 10 ns |
| `mdio` hold after the `mdc` rising edge, PHY to MAC | 0 ns |
| `mdio` output delay after the `mdc` rising edge, MAC to PHY | 0 to 300 ns |

### 4.5 Reset sequence

Reset may assert at any time, with no clock edge needed; the synchroniser clears at once, and the whole domain stops. Reset is released only on a clock edge, two cycles after `arst_n` goes high, and the core reports `mac_ready` two cycles later.

```timing
title: Reset assertion and release
header: One tick is half a clock cycle
grid: full
signals:
  - { name: pll_lock, type: control, wave: "0 1 . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . ." }
  - { name: ref_clk, wave: "1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0" }
  - { name: arst_n, type: control, wave: "0 . . . . 1 . . . . . . . . . . . . . 0 . . . . 1 . . . . . . . . ." }
  - { name: rst_q1, type: control, wave: "0 . . . . . 1 . . . . . . . . . . . . 0 . . . . . . 1 . . . . . . ." }
  - { name: rst_n_sync, type: control, wave: "0 . . . . . . . 1 . . . . . . . . . . 0 . . . . . . . . 1 . . . . ." }
  - { name: mac_ready, type: control, wave: "0 . . . . . . . . . . . 1 . . . . . . 0 . . . . . . . . . . . . 1 ." }
regions:
  - { from: 0, to: 5, text: in reset, color: butter }
  - { from: 5, to: 8, text: "release: 2 cycles", color: mint }
  - { from: 19, to: 24, text: async assertion, color: rose }
style: { tick-width: 27 }
```

*Figure 4.8: Asynchronous assertion and synchronous release. `rst_q1` and `rst_n_sync` are the two flops of the reset synchroniser.*

## 5. Register map

### 5.1 Address map

All registers are 32 bits wide and word aligned. Writes to reserved bits are ignored and reserved bits read as 0.

| Offset | Name | Access | Reset value | Purpose |
|---|---|---|---|---|
| `0x000` | `IP_ID` | RO | `0x4C45_4D41` | identifies the core ("LEMA") |
| `0x004` | `IP_VERSION` | RO | `0x0001_0002` | major in `[31:16]`, minor in `[15:0]` |
| `0x010` | `MAC_CTRL` | RW | `0x0000_0274` | main configuration |
| `0x014` | `MAC_STATUS` | RO | `0x0000_0002` | link and engine status |
| `0x020` | `MAC_ADDR_LO` | RW | `0` | station address `[31:0]` |
| `0x024` | `MAC_ADDR_HI` | RW | `0` | station address `[47:32]` |
| `0x028` | `FILTER_CTRL` | RW | `0x0000_0001` | address filter modes |
| `0x030` | `HASH_LO` | RW | `0` | multicast hash `[31:0]` |
| `0x034` | `HASH_HI` | RW | `0` | multicast hash `[63:32]` |
| `0x040` | `PAUSE_CTRL` | RW | `0` | pause quanta to send, send request |
| `0x044` | `FIFO_THRESH` | RW | `0x0200_0300` | XOFF and XON levels |
| `0x050` | `MDIO_CTRL` | RW | `0x001F_0000` | MDIO transaction control |
| `0x054` | `MDIO_DATA` | RW | `0` | MDIO read or write data |
| `0x060` | `INT_STATUS` | W1C | `0` | pending interrupts |
| `0x064` | `INT_ENABLE` | RW | `0` | interrupt mask |
| `0x070` | `STAT_CTRL` | RW | `0` | statistics options |
| `0x100` to `0x12C` | statistics counters | RO | `0` | see section 3.5 |

### 5.2 Register descriptions

#### MAC_CTRL (0x010)

| Bits | Name | Access | Reset | Description |
|---|---|---|---|---|
| 31 | `SOFT_RESET` | W1S | 0 | Resets the datapaths and counters; clears itself when done |
| 30:11 | | | 0 | Reserved |
| 10 | `LOOPBACK` | RW | 0 | Loops transmitted frames back to the receive path |
| 9 | `STRIP_FCS` | RW | 1 | Remove the FCS from received frames |
| 8 | `FLOW_CTRL_EN` | RW | 0 | Obey and send PAUSE frames |
| 7 | `PROMISC` | RW | 0 | Accept every frame |
| 6 | `FCS_INS_EN` | RW | 1 | Add the FCS on transmit |
| 5 | `PAD_EN` | RW | 1 | Pad short frames on transmit |
| 4:3 | `SPEED` | RW | `0b10` | `00` 10 Mb/s, `01` 100 Mb/s, `10` 1000 Mb/s |
| 2 | `FULL_DUPLEX` | RW | 1 | Must be 1; half-duplex is not supported |
| 1 | `RX_EN` | RW | 0 | Enable the receive path |
| 0 | `TX_EN` | RW | 0 | Enable the transmit path |

```register
title: MAC_CTRL (0x010)
lanes: 2
numbers: all
fields:
  - { name: TX_EN, bits: 1, type: RW, attr: ["RW", "0"] }
  - { name: RX_EN, bits: 1, type: RW, attr: ["RW", "0"] }
  - { name: FULL_DUPLEX, bits: 1, type: RW, attr: ["RW", "1"] }
  - { name: SPEED, bits: 2, type: RW, attr: ["RW", "0b10"] }
  - { name: PAD_EN, bits: 1, type: RW, attr: ["RW", "1"] }
  - { name: FCS_INS_EN, bits: 1, type: RW, attr: ["RW", "1"] }
  - { name: PROMISC, bits: 1, type: RW, attr: ["RW", "0"] }
  - { name: FLOW_CTRL_EN, bits: 1, type: RW, attr: ["RW", "0"] }
  - { name: STRIP_FCS, bits: 1, type: RW, attr: ["RW", "1"] }
  - { name: LOOPBACK, bits: 1, type: RW, attr: ["RW", "0"] }
  - { bits: 20 }
  - { name: SOFT_RESET, bits: 1, type: W1S, attr: ["W1S", "0"] }
style:
  colors: { RW: sky, W1S: peach }
  bit-width: 40
  row-height: 120
```

*Figure 5.1: MAC_CTRL. Reserved bits are hatched and read as zero.*

#### MDIO_CTRL (0x050)

| Bits | Name | Access | Reset | Description |
|---|---|---|---|---|
| 31 | `BUSY` | RO | 0 | A transaction is running |
| 30 | `START` | W1S | 0 | Start a transaction; clears itself |
| 29:24 | | | 0 | Reserved |
| 23:16 | `MDC_DIV` | RW | `0x1F` | Clock divider (about 1.95 MHz at 125 MHz) |
| 15:12 | | | 0 | Reserved |
| 11:10 | `OP` | RW | 0 | `01` write, `10` read |
| 9:5 | `PHYAD` | RW | 0 | PHY address |
| 4:0 | `REGAD` | RW | 0 | Register address in the PHY |

```register
title: MDIO_CTRL (0x050)
lanes: 2
fields:
  - { name: REGAD, bits: 5, type: RW, attr: ["RW", "0"] }
  - { name: PHYAD, bits: 5, type: RW, attr: ["RW", "0"] }
  - { name: OP, bits: 2, type: RW, attr: ["RW", "0"] }
  - { bits: 4 }
  - { name: MDC_DIV, bits: 8, type: RW, attr: ["RW", "0x1F"] }
  - { bits: 6 }
  - { name: START, bits: 1, type: W1S, attr: ["W1S", "0"] }
  - { name: BUSY, bits: 1, type: RO, attr: ["RO", "0"] }
style:
  colors: { RW: sky, W1S: peach, RO: stone }
  bit-width: 40
  row-height: 60
```

*Figure 5.2: MDIO_CTRL.*

#### INT_STATUS (0x060) and INT_ENABLE (0x064)

| Bit | Name | Set when |
|---|---|---|
| 7 | `PAUSE_RX` | a PAUSE frame was received |
| 6 | `MDIO_DONE` | an MDIO transaction finished |
| 5 | `LINK_CHANGE` | the PHY link state changed |
| 4 | `TX_UNDERRUN` | the TX FIFO ran dry in the middle of a frame |
| 3 | `RX_OVERFLOW` | a frame was lost because the RX FIFO was full |
| 2 | `RX_FCS_ERR` | a frame arrived with a bad FCS |
| 1 | `RX_FRAME` | a frame was written to the RX FIFO |
| 0 | `TX_DONE` | a frame finished transmitting |

<details>
<summary>The remaining registers</summary>

| Register | Fields |
|---|---|
| `MAC_STATUS` | `[6]` `TX_PAUSED`, `[5]` `RX_BUSY`, `[4]` `TX_BUSY`, `[3:2]` `SPEED_DET`, `[1]` `RESET_DONE`, `[0]` `LINK_UP` |
| `FILTER_CTRL` | `[2]` `HASH_EN`, `[1]` `ACCEPT_MCAST_ALL`, `[0]` `ACCEPT_BCAST` |
| `PAUSE_CTRL` | `[16]` `TX_PAUSE_REQ` (W1S), `[15:0]` `TX_QUANTA` |
| `FIFO_THRESH` | `[31:16]` `XON_LEVEL`, `[15:0]` `XOFF_LEVEL`, both in units of 8 bytes |
| `MDIO_DATA` | `[15:0]` `DATA` |
| `STAT_CTRL` | `[0]` `CLR_ON_RD` |

</details>

### 5.3 Header files

The register offsets and fields are available as a C header and a SystemVerilog package, generated from one description so that they cannot disagree.

```yaml
# lemac.regs.yaml: the single source of the register description
block: lemac
width: 32
registers:
  - name: MAC_CTRL
    offset: 0x010
    reset: 0x274
    fields:
      - { name: TX_EN,        bits: [0, 0], access: RW }
      - { name: RX_EN,        bits: [1, 1], access: RW }
      - { name: FULL_DUPLEX,  bits: [2, 2], access: RW, reset: 1 }
      - { name: SPEED,        bits: [4, 3], access: RW, reset: 2 }
      - { name: SOFT_RESET,   bits: [31, 31], access: W1S }
```

```c
#define LEMAC_BASE        0x40010000u

#define LEMAC_MAC_CTRL    (LEMAC_BASE + 0x010u)
#define   MAC_CTRL_TX_EN         (1u << 0)
#define   MAC_CTRL_RX_EN         (1u << 1)
#define   MAC_CTRL_FULL_DUPLEX   (1u << 2)
#define   MAC_CTRL_SPEED(x)      (((x) & 0x3u) << 3)
#define   MAC_CTRL_SOFT_RESET    (1u << 31)

#define LEMAC_MAC_STATUS  (LEMAC_BASE + 0x014u)
#define   MAC_STATUS_LINK_UP     (1u << 0)
#define   MAC_STATUS_RESET_DONE  (1u << 1)
```

## 6. Programming guide

### 6.1 Initialisation

The sequence below brings the link up. Steps 1 and 2 are needed only after power-up or a software reset.

```mermaid
sequenceDiagram
  autonumber
  participant SW as Driver
  participant MAC as LEMAC-1G
  participant PHY as PHY
  SW->>MAC: MAC_CTRL.SOFT_RESET = 1
  MAC-->>SW: MAC_STATUS.RESET_DONE = 1
  SW->>MAC: station address, filters, FIFO thresholds
  SW->>MAC: MDIO read of PHY ID (registers 2 and 3)
  MAC->>PHY: MDIO frame
  PHY-->>MAC: PHY ID
  SW->>MAC: MDIO write: restart auto-negotiation
  PHY-->>MAC: link up, 1000 Mb/s, full duplex
  MAC-->>SW: irq (LINK_CHANGE)
  SW->>MAC: MAC_CTRL.SPEED = 2, TX_EN = 1, RX_EN = 1
```

*Figure 6.1: Bringing the link up.*

```c
static int lemac_init(const uint8_t mac[6])
{
    lemac_write(LEMAC_MAC_CTRL, MAC_CTRL_SOFT_RESET);
    while (!(lemac_read(LEMAC_MAC_STATUS) & MAC_STATUS_RESET_DONE))
        ;                         /* takes a few cycles */

    lemac_write(LEMAC_MAC_ADDR_LO, mac[0] | mac[1] << 8 | mac[2] << 16
                                   | (uint32_t)mac[3] << 24);
    lemac_write(LEMAC_MAC_ADDR_HI, mac[4] | mac[5] << 8);
    /* XON at 4096 bytes, XOFF at 6144 bytes, in units of 8 bytes */
    lemac_write(LEMAC_FIFO_THRESH, (0x200u << 16) | 0x300u);

    if (lemac_phy_start_autoneg() != 0)
        return -1;
    return 0;
}

/* Called from the interrupt handler when LINK_CHANGE is set. */
/* speed: 0 = 10, 1 = 100, 2 = 1000 Mb/s */
static void lemac_link_up(unsigned speed)
{
    uint32_t ctrl = lemac_read(LEMAC_MAC_CTRL);
    ctrl &= ~MAC_CTRL_SPEED(3);
    ctrl |= MAC_CTRL_SPEED(speed) | MAC_CTRL_TX_EN | MAC_CTRL_RX_EN;
    lemac_write(LEMAC_MAC_CTRL, ctrl);
}
```

### 6.2 Sending and receiving

1. **Send.** Write the frame to the TX stream, from the destination address to the last byte of the payload, with `tlast` on the final beat. The core pads and adds the FCS. `TX_DONE` is set when the frame has left the core.
2. **Receive.** Read the frame from the RX stream. If `tuser` is high with `tlast`, the frame had a bad FCS and should be discarded.
3. **Back-pressure.** The host controls the pace of transmission through `tready`. Nothing can be done about the pace of reception, so the sink must be at least as fast as the link (section 4.1).

### 6.3 Changing the link speed

> **Warning**
> Change `SPEED` only while both `TX_EN` and `RX_EN` are 0 and `TX_BUSY` and `RX_BUSY` are both 0. A change in the middle of a frame corrupts that frame and may leave the PHY interface out of step with its clock.

1. Clear `TX_EN` and `RX_EN`.
2. Wait until `MAC_STATUS.TX_BUSY` and `MAC_STATUS.RX_BUSY` are 0.
3. Write the new `SPEED` value.
4. Set `TX_EN` and `RX_EN` again.

## 7. Performance, area and power

All figures in this chapter are estimates for a 28 nm process, typical corner, before layout. They show the shape of the data a real specification would give.

### 7.1 Throughput

The core sustains the full line rate at every frame size, provided the host keeps up. The frame rate falls as frames get longer, because each frame carries the same 20 bytes of preamble, SFD and gap.

```mermaid
xychart-beta
  title "Frames per second at 1 Gb/s, by payload size"
  x-axis "Payload (bytes)" [46, 64, 128, 256, 512, 1024, 1500]
  y-axis "Thousand frames per second" 0 --> 1600
  bar [1488, 1225, 753, 425, 227, 118, 81]
```

*Figure 7.1: Frame rate against payload size.*

The useful share of the line rate is the payload divided by the bytes the frame occupies, $\eta = P / (P + 38)$:

| Payload | Bytes on the wire | Efficiency |
|---|---|---|
| 46 | 84 | 54.8 % |
| 128 | 166 | 77.1 % |
| 512 | 550 | 93.1 % |
| 1500 | 1538 | 97.5 % |

### 7.2 Area

```mermaid
pie showData
  title Gate area by block (kGE, total 61.0)
  "TX engine" : 14.2
  "RX engine" : 17.8
  "Statistics counters" : 9.6
  "Registers and APB" : 6.4
  "PHY interface" : 4.9
  "Flow control" : 3.1
  "CDC synchronisers" : 3.2
  "MDIO master" : 1.8
```

*Figure 7.2: Estimated logic area. The two 8 KiB FIFOs are memory macros and are not included.*

### 7.3 Power and frequency

| Quantity | Estimate | Condition |
|---|---|---|
| Dynamic power, 1 Gb/s, full load | 4.2 mW | 0.9 V, 125 MHz, typical |
| Dynamic power, idle link | 0.6 mW | clock gating on |
| Leakage | 0.05 mW | typical |
| `clk_host` maximum | 250 MHz | worst-case corner |
| `gtx_clk`, `rx_clk` | 125 MHz | all corners |

At 125 MHz the period is $T = 8$ ns. The slack of a path is the period less everything the path uses:

$$
t_{slack} = T - t_{clk \to q} - t_{logic} - t_{su}
$$

## 8. Verification

### 8.1 Strategy

Verification uses a UVM environment with one agent for each interface. A reference model predicts every frame the core should send and receive, and a scoreboard compares the prediction with what the core did. The PHY model can inject FCS errors, runts, oversize frames and clock jitter.

```mermaid
flowchart TB
  TEST["Test sequences"] --> TXA
  TEST --> APBA
  TEST --> PHYA
  subgraph ENV["UVM environment"]
    TXA["TX stream agent"]
    RXA["RX stream agent"]
    APBA["APB agent"]
    PHYA["PHY model<br/>GMII and RGMII"]
    REF["Reference model"]
    SB["Scoreboard"]
    COV["Functional coverage"]
  end
  TXA --> DUT["LEMAC-1G"]
  APBA --> DUT
  PHYA --> DUT
  DUT --> RXA
  DUT --> PHYA
  TXA --> REF
  PHYA --> REF
  REF --> SB
  RXA --> SB
  PHYA --> SB
  SB --> COV
```

*Figure 8.1: Testbench structure.*

### 8.2 Test plan

| Test | Covers | Kind | Passes when |
|---|---|---|---|
| `tx_basic` | `REQ-TX-001` | directed | frames of 64 and 1518 bytes appear on the PHY intact |
| `tx_backpressure` | `REQ-TX-002` | random | the frame is intact when `tready` toggles at random |
| `tx_pad_short` | `REQ-TX-004` | directed | frames of 1 to 59 bytes leave as 64 bytes with a good FCS |
| `tx_fcs` | `REQ-TX-005` | random | every transmitted FCS matches the reference CRC |
| `rx_good` | `REQ-RX-001` | directed | good frames arrive with the right data |
| `rx_fcs_error` | `REQ-RX-003` | directed | bad frames arrive with `tuser` and `FCS_ERR` |
| `rx_oversize` | `REQ-RX-006` | directed | frames over 2000 bytes are truncated and counted |
| `rx_filter` | `REQ-RX-002` | random | only frames matching the filters reach the host |
| `pause_rx` | `REQ-FC-001` | directed | transmission stops for the right time |
| `pause_tx` | `REQ-FC-002` | directed | a PAUSE frame appears at the XOFF level |
| `reset_async` | `REQ-CLK-001` | directed | reset asserts and releases as in section 4.5 |
| `mdio_rw` | `REQ-MGT-001` | directed | reads and writes match the PHY model |

Run one test, or the whole regression, from the command line:

```bash
make test TEST=tx_backpressure SEED=42 PHY_IF=RGMII
make regress JOBS=16 SEEDS=20
```

### 8.3 Coverage goals

| Kind | Goal at closure |
|---|---|
| Line coverage | 100 % (with reviewed exclusions) |
| Branch coverage | 98 % |
| Toggle coverage | 95 % |
| FSM state and transition coverage | 100 % |
| Functional coverage | 100 % of the defined bins |

The functional bins cross the frame length (1 to 2000 bytes, grouped), the address kind (unicast, multicast, broadcast), the link speed, the FCS result, and the state of flow control.

### 8.4 Requirements and traceability

- [x] `REQ-TX-001`: A frame is sent only when all of it is in the TX FIFO.
- [x] `REQ-TX-002`: The core accepts a stalled source without losing data.
- [x] `REQ-TX-004`: Frames shorter than 60 bytes are padded to 60 bytes before the FCS.
- [x] `REQ-RX-003`: A frame with a bad FCS is passed on and flagged with `tuser`.
- [ ] `REQ-RX-006`: A frame longer than 2000 bytes is truncated and flagged. *(test written, not yet passing)*
- [ ] `REQ-CLK-001`: Reset releases only on a clock edge. *(waiting for the gate-level model)*

```mermaid
requirementDiagram
  requirement REQ_TX_004 {
    id: "REQ-TX-004"
    text: "Pad frames shorter than 60 bytes"
    risk: low
    verifymethod: test
  }
  requirement REQ_RX_003 {
    id: "REQ-RX-003"
    text: "Pass on and flag bad-FCS frames"
    risk: medium
    verifymethod: test
  }
  element tx_pad_short {
    type: "test case"
  }
  element rx_fcs_error {
    type: "test case"
  }
  tx_pad_short - verifies -> REQ_TX_004
  rx_fcs_error - verifies -> REQ_RX_003
```

*Figure 8.2: Two requirements and the tests that verify them.*

### 8.5 Closure plan

Verification closes in the ten weeks that follow the directed tests. The coverage review at the end is the exit criterion.

```timeline
id: closure-plan
title: Verification closure plan
today: 2026-11-17
axis: { labels: [week, month] }
rows:
  - label: Regression
    start: 2026-11-02
    phases:
      - { name: Directed tests, duration: 2w }
      - { name: Constrained random, duration: 4w, margin: 1w }
      - { name: Coverage closure, duration: 3w, margin: 1w }
      - { name: Gate-level sims, duration: 1w }
    milestones:
      - { name: Directed tests done, date: 2026-11-16, symbol: circle }
      - { name: 95% coverage, date: 2026-12-14, margin: 1w }
      - { name: Closure review, date: 2027-01-11, margin: 1w, symbol: flag }
```

*Figure 8.3: Verification closure plan. The hatched zones show where a date may move.*

## 9. Implementation and integration

### 9.1 Constraints

The core is constrained with the clocks below. The three domains are treated as asynchronous to each other; the crossings are covered by the structures in section 9.2.

```tcl
create_clock -name clk_host -period 4.000 [get_ports clk_host]
create_clock -name gtx_clk  -period 8.000 [get_ports gtx_clk]
create_clock -name rx_clk   -period 8.000 [get_ports rx_clk]

set_clock_groups -asynchronous \
  -group [get_clocks clk_host] \
  -group [get_clocks gtx_clk]  \
  -group [get_clocks rx_clk]

# RGMII receive: data is centred on the clock (section 4.3)
set rgmii_in [get_ports {rxd[*] rx_ctl}]
set_input_delay -clock rx_clk -max 3.0 $rgmii_in
set_input_delay -clock rx_clk -min 1.0 $rgmii_in
set_input_delay -clock rx_clk -max 3.0 -clock_fall -add_delay $rgmii_in
set_input_delay -clock rx_clk -min 1.0 -clock_fall -add_delay $rgmii_in
```

### 9.2 Clock domain crossings

| From | To | Signals | Structure |
|---|---|---|---|
| `clk_host` | `gtx_clk` | TX frames | asynchronous FIFO, Gray-coded pointers |
| `rx_clk` | `clk_host` | RX frames | asynchronous FIFO, Gray-coded pointers |
| `clk_host` | `gtx_clk` | speed, enables, pause hold | two-flop synchroniser, held steady for 3 cycles |
| `rx_clk` | `clk_host` | status strobes | pulse stretcher and two-flop synchroniser |
| `gtx_clk`, `rx_clk` | `clk_host` | counter increments | toggle synchroniser |

### 9.3 Design for test

All flops are scannable. The asynchronous FIFOs have a bypass mode for scan, and the reset synchronisers are bypassed by a test-mode input. The core has no memory built-in self-test of its own; the FIFO macros come with theirs.

### 9.4 Integration checklist

- [x] Connect `clk_host`, `gtx_clk` and `rx_clk`, and check that all three run before reset is released.
- [x] Tie `s_apb_*` to the SoC register bus at a 4 KiB aligned base address.
- [x] Connect `irq` to the interrupt controller as a level-sensitive input.
- [ ] Choose `PHY_IF` and constrain the pads (section 9.1).
- [ ] Run the lint, CDC and reset checks on the integrated netlist.
- [ ] Run the PHY bring-up sequence in section 6.1 on the first silicon.

### 9.5 Deliverables

| Deliverable | Format | Available |
|---|---|---|
| RTL | SystemVerilog | release 1.0 |
| Testbench and tests | UVM | release 1.0 |
| Constraints | SDC | release 1.0 |
| Register description | YAML, C header, SV package, HTML | release 1.0 |
| Driver | C | release 1.0 |
| This specification | Markdown, PDF | release 1.0 |

## 10. Project plan

### 10.1 Schedule

```timeline
id: ip-schedule
title: LEMAC-1G v1.0 schedule
today: 2026-11-17
axis: { labels: [month, quarter, year] }
rows:
  - label: RTL and verification
    start: 2026-01-12
    phases:
      - { name: Architecture, end: 2026-02-27 }
      - { name: RTL design, end: 2026-06-30, margin: 2w }
      - { name: Verification, end: 2027-01-11, margin: 3w }
      - { name: Synthesis and DFT, end: 2027-03-05, margin: 2w }
    milestones:
      - { name: Spec freeze, date: 2026-02-27, symbol: flag }
      - { name: RTL freeze, date: 2026-06-30 }
      - { name: Coverage closed, date: 2027-01-11, margin: -1w/+3w, symbol: circle }
      - { name: Netlist release, date: 2027-03-05, margin: 2w, symbol: star }
  - label: Software
    start: 2026-05-04
    phases:
      - { name: Driver, end: 2026-09-18 }
      - { name: Integration test, end: 2027-02-12, margin: 2w }
    milestones:
      - { name: Driver 1.0, date: 2026-09-18, symbol: triangle }
  - label: SoC integration
    start: 2026-07-06
    phases:
      - { name: Integration, end: 2027-04-30, margin: 3w }
      - { name: Back-end, end: 2027-08-27, margin: 4w }
    milestones:
      - { name: SoC tape-out, date: 2027-08-27, margin: -1w/+4w, symbol: flag }
```

*Figure 10.1: Schedule. The hatched zones and error bars show how far a date may move, and the line marks the date of this revision.*

The critical path runs through verification closure. A slip of more than three weeks there moves the netlist release, and with it the SoC tape-out.

### 10.2 Roadmap

```timeline
id: roadmap
title: Product roadmap
axis: { unit: year, gridlines: tick }
rows:
  - label: LEMAC-1G
    start: 2026
    phases:
      - { name: Development, end: 2027-Q2 }
      - { name: Production, end: 2031 }
      - { name: Maintenance, end: 2034 }
    milestones:
      - { name: v1.0 release, date: 2027-03, symbol: star }
  - label: LEMAC-10G
    start: 2027-Q3
    phases:
      - { name: Study, end: 2028 }
      - { name: Development, end: 2029-Q4, margin: 6m }
    milestones:
      - { name: Decision gate, date: 2028, margin: 3m }
```

*Figure 10.2: Roadmap. The 10 Gb/s successor is a study until the decision gate.*

### 10.3 Risks

| Risk | Likelihood | Effect | Mitigation |
|---|---|---|---|
| RGMII timing fails on the target pads | medium | rework of the PHY interface | early pad-level simulation; spare delay taps |
| Coverage closure takes longer than planned | medium | netlist release slips | add random seeds early; review exclusions weekly |
| The PHY model hides a real-PHY quirk | low | late bug found in bring-up | run the directed tests against a real PHY board |
| Driver and RTL disagree on a register | low | bring-up delay | generate both from `lemac.regs.yaml` |

## Appendix A. CRC-32

The FCS is the CRC-32 of IEEE 802.3. Its generator polynomial is

$$
G(x) = x^{32} + x^{26} + x^{23} + x^{22} + x^{16} + x^{12} + x^{11} + x^{10} + x^{8} + x^{7} + x^{5} + x^{4} + x^{2} + x + 1
$$

which is `0x04C11DB7` with the leading term left out. The register is preset to all ones, the data is fed in least significant bit first, and the result is inverted before it is sent. A receiver that includes the FCS in the calculation ends with the constant `0xC704DD7B` if the frame is intact.

```systemverilog
// One byte of the CRC-32, reflected form (polynomial 0xEDB88320).
function automatic logic [31:0] crc32_byte(
    input logic [31:0] crc,
    input logic [7:0]  data);
  logic [31:0] c = crc ^ {24'b0, data};
  for (int i = 0; i < 8; i++)
    c = c[0] ? (c >> 1) ^ 32'hEDB88320 : c >> 1;
  return c;
endfunction
```

## Appendix B. Revision history

| Revision | Date | Author | Changes |
|---|---|---|---|
| 0.1 | 12 January 2026 | A. Rivera | First outline |
| 0.5 | 27 February 2026 | A. Rivera | Interfaces and registers; spec freeze |
| 1.0 | 30 June 2026 | J. Okafor | Verification and implementation chapters |
| 1.1 | 18 September 2026 | J. Okafor | Software guide; driver examples |
| 1.2 | 17 November 2026 | J. Okafor | Timing diagrams, closure plan, review comments |

## Appendix C. Open issues

- [x] Decide the XOFF and XON defaults (section 3.4).
- [x] Add the reset timing diagram.
- [ ] Confirm the RGMII setup and hold times with the PHY vendor.
- [ ] Add a 4 KiB FIFO area figure.
- [ ] Decide whether `rx_stat` should also report the frame length.

For the format of the schedule charts in this document, see the [timelines reference](../timelines.md).

[^8023]: IEEE Std 802.3-2022, *Standard for Ethernet*. Clause 4 defines the MAC, clause 22 the MII and MDIO, clause 31 the MAC control and PAUSE frames.
[^axi]: Arm IHI 0051, *AMBA AXI-Stream Protocol Specification*.
[^apb]: Arm IHI 0024, *AMBA APB Protocol Specification*.
