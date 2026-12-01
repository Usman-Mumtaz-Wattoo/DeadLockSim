# DEADLOCKLAB
## An Interactive Deadlock Detection Simulator

**Project Category:** Operating Systems  
**Project Type:** Web-Based Educational Application

---

## 1. Introduction

An operating system manages computer resources and provides them to different processes. These resources may include memory, files, printers, devices, and other hardware or software components.

When multiple processes compete for limited resources, certain situations can occur in which processes become unable to continue their execution. One such situation is called a deadlock.

DeadlockLab is an interactive web-based simulator designed to demonstrate how deadlocks occur and how they can be detected.

The application allows users to create processes and resources, establish allocation and request relationships, visualize the system using a Resource Allocation Graph, and execute a deadlock detection algorithm.

The purpose of this project is to make the theoretical concepts of deadlocks easier to understand through practical simulation.

## 2. Problem Statement

Deadlock is an important concept in operating systems, but understanding how processes become blocked because of resource dependencies can be difficult through theoretical explanations alone.

Students often need to understand:
- How processes acquire resources.
- How resources are allocated.
- Why processes request additional resources.
- How circular waiting occurs.
- How an operating system can identify processes involved in a deadlock.

DeadlockLab addresses this problem by providing a visual and interactive environment where students can create different resource allocation scenarios and observe their outcomes.

## 3. Project Objectives

The main objectives are:

1. To understand the concept of deadlock in operating systems.
2. To simulate multiple processes and resource types.
3. To demonstrate resource allocation and resource requests.
4. To visualize resource relationships using a Resource Allocation Graph.
5. To implement the standard deadlock detection algorithm.
6. To identify processes that cannot complete because of unavailable resources.
7. To explain the detection result through detailed steps.

## 4. Theoretical Background

### 4.1 What is a Deadlock?

A deadlock is a situation in which a group of processes becomes permanently blocked because every process is waiting for a resource that another process in the group is holding.

For example:

- Process P1 holds Resource R1 and requests R2.
- Process P2 holds Resource R2 and requests R1.

P1 cannot continue until it receives R2.

P2 cannot continue until it receives R1.

Neither process can release its currently held resource because both are waiting for the other process.

This situation is called a deadlock.

### 4.2 Necessary Conditions for Deadlock

Four conditions must hold simultaneously for a deadlock to occur.

**1. Mutual Exclusion**

At least one resource must be non-shareable, meaning only one process can use a particular instance at a time.

**2. Hold and Wait**

A process is holding at least one resource while waiting for additional resources.

**3. No Preemption**

Resources cannot be forcibly taken away from a process. They must be released voluntarily.

**4. Circular Wait**

A circular chain of processes exists in which every process waits for a resource held by the next process.

### 4.3 Resource Allocation Graph

A Resource Allocation Graph (RAG) is a directed graph used to represent relationships between processes and resources.

It contains two types of nodes:

- Process nodes, represented by circles.
- Resource nodes, represented by rectangles.

It also contains two types of directed edges:

**Request Edge**

A directed edge from a process to a resource.

```text
P1 → R1
```

This means P1 is requesting R1.

**Allocation Edge**

A directed edge from a resource to a process.

```text
R1 → P1
```

This means R1 has been allocated to P1.

A cycle in a resource allocation graph indicates a deadlock when every resource type involved has exactly one instance. With multiple resource instances, a cycle alone is not sufficient to prove deadlock.

## 5. System Design and Architecture

DeadlockLab uses a simple client-server architecture.

### Frontend

The frontend is responsible for:
- Displaying the application interface.
- Managing process and resource creation.
- Maintaining the current simulation relationships.
- Updating the Resource Allocation Graph.
- Sending simulation data to the backend.
- Displaying the detection results.

### Backend

The backend is developed using Python and Flask.

Its responsibilities include:
- Receiving simulation data.
- Validating incoming data.
- Calling the deadlock detection algorithm.
- Returning the detection result as JSON.

### Detection Engine

The detection engine is implemented separately in:

```text
engine/detection.py
```

This separation keeps the deadlock detection logic independent of the web interface.

## 6. Deadlock Detection Algorithm

DeadlockLab implements the standard deadlock detection algorithm for systems that can have multiple instances of resource types.

The algorithm uses the following data structures:

### Available

Represents the number of currently available instances of each resource type.

### Allocation

Represents the number of resource instances currently allocated to each process.

### Request

Represents the additional resource instances currently requested by each process.

### Work

A temporary vector used during the detection algorithm.

Initially:

```text
Work = Available
```

### Finish

A Boolean value indicating whether a process can finish.

A process that holds no resources is initially marked as finished for the purposes of the detection algorithm.

### Algorithm Steps

**Step 1: Initialize Work**

Copy the Available vector into Work.

**Step 2: Initialize Finish**

For each process:

- If it has no allocated resources, set Finish to True.
- Otherwise, set Finish to False.

**Step 3: Find a Process**

Find an unfinished process whose remaining Request is less than or equal to Work for every resource type.

In mathematical form:

```text
Request[i] <= Work
```

**Step 4: Release Resources**

If such a process exists, assume it completes.

Add its allocated resources back to Work:

```text
Work = Work + Allocation[i]
```

Then mark:

```text
Finish[i] = True
```

**Step 5: Repeat**

Repeat the process until no unfinished process can satisfy its remaining resource request.

**Step 6: Identify Deadlocked Processes**

Any process that remains unfinished is considered deadlocked by this detection algorithm.

If all processes finish, no deadlock is detected.

## 7. Example Simulation

Consider the following system:

### Processes

P1 and P2.

### Resources

R1 and R2, each having one instance.

### Current Allocation

| Process | R1 | R2 |
|---|---:|---:|
| P1 | 1 | 0 |
| P2 | 0 | 1 |

### Current Requests

| Process | R1 | R2 |
|---|---:|---:|
| P1 | 0 | 1 |
| P2 | 1 | 0 |

### Available Resources

| Resource | Available |
|---|---:|
| R1 | 0 |
| R2 | 0 |

### Detection

Initially:

```text
Work = [0, 0]
```

P1 requests one instance of R2, but no R2 instance is available.

P2 requests one instance of R1, but no R1 instance is available.

Neither process can finish.

Therefore:

```text
Finish[P1] = False
Finish[P2] = False
```

### Result

```text
DEADLOCK DETECTED

Deadlocked Processes:
P1, P2
```

P1 is waiting for R2, which is held by P2.

P2 is waiting for R1, which is held by P1.

Neither process can proceed under the current resource allocation.

## 8. Technologies Used

| Technology | Application |
|---|---|
| Python | Backend logic |
| Flask | Web framework and API |
| HTML | Structure of the interface |
| CSS | Styling and layout |
| JavaScript | Interactive simulation |
| Cytoscape.js | Graph visualization |
| Lucide | Icons |

## 9. Implementation

The project is divided into separate components.

**app.py**

Creates the Flask application, serves the main interface, provides a health-check endpoint, and exposes the deadlock detection API.

**engine/detection.py**

Contains the algorithm responsible for analyzing resource allocation and request information.

**templates/index.html**

Contains the main application interface, including the dashboard, graph, process manager, resource manager, relationship manager, detection panel, event history, and settings.

**static/css/style.css**

Controls the visual appearance, layout, colors, and responsive styling.

**static/js/app.js**

Handles frontend interactions, simulation data, graph updates, API communication, event history, and settings.

## 10. Testing

The application can be tested using different scenarios.

### Test Case 1: No Deadlock

Create processes and resources, but do not create a circular blocking situation.

Expected result:

```text
NO DEADLOCK
```

### Test Case 2: Two-Process Deadlock

- P1 holds R1.
- P2 holds R2.
- P1 requests R2.
- P2 requests R1.

Expected result:

```text
DEADLOCK DETECTED
P1, P2
```

### Test Case 3: Resource Release

Create the deadlock scenario and release one of the allocated resources.

Run detection again.

Expected result:

```text
NO DEADLOCK
```

### Test Case 4: Graph Layout

Change the graph layout using the settings section.

Expected result:

The graph rearranges according to the selected layout.

## 11. Limitations

- DeadlockLab is an educational simulator and does not detect deadlocks in actual operating system processes.
- Simulation data and event history are currently maintained in browser memory and do not persist after a page refresh.
- The application focuses on deadlock detection rather than implementing a complete operating system resource manager.
- Multiple-instance resource types require the detection algorithm rather than relying only on graph cycle detection.

## 12. Future Enhancements

Possible future improvements include:

1. Persistent storage using an SQLite database.
2. Saving and loading simulation scenarios.
3. Automatic deadlock recovery.
4. Visual highlighting of deadlocked processes and resource relationships.
5. Predefined demonstration scenarios.
6. More detailed algorithm execution visualization.
7. Exporting simulation results and reports.

## 13. Conclusion

DeadlockLab demonstrates how deadlocks occur when multiple processes compete for limited resources.

The project combines operating system theory with practical implementation through an interactive web application.

By allowing users to create processes, configure resources, establish relationships, visualize resource allocation, and execute the detection algorithm, DeadlockLab provides a practical way to understand one of the most important concepts in operating systems.

The project also demonstrates the use of Python, Flask, JavaScript, and graph visualization to develop an educational software application.