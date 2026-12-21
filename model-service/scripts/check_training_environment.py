from __future__ import annotations

import argparse
import ctypes
import json
import os
import platform
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

SERVICE_ROOT = Path(__file__).resolve().parents[1]


def _windows_memory() -> dict[str, float] | None:
    if sys.platform != "win32":
        return None

    class MemoryStatus(ctypes.Structure):
        _fields_ = [
            ("dwLength", ctypes.c_ulong),
            ("dwMemoryLoad", ctypes.c_ulong),
            ("ullTotalPhys", ctypes.c_ulonglong),
            ("ullAvailPhys", ctypes.c_ulonglong),
            ("ullTotalPageFile", ctypes.c_ulonglong),
            ("ullAvailPageFile", ctypes.c_ulonglong),
            ("ullTotalVirtual", ctypes.c_ulonglong),
            ("ullAvailVirtual", ctypes.c_ulonglong),
            ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
        ]

    status = MemoryStatus()
    status.dwLength = ctypes.sizeof(MemoryStatus)
    if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
        return None
    gib = 1024**3
    return {
        "total_gb": round(status.ullTotalPhys / gib, 2),
        "available_gb": round(status.ullAvailPhys / gib, 2),
    }


def _windows_cpu_name() -> str | None:
    if sys.platform != "win32":
        return None
    try:
        import winreg

        with winreg.OpenKey(
            winreg.HKEY_LOCAL_MACHINE,
            r"HARDWARE\DESCRIPTION\System\CentralProcessor\0",
        ) as key:
            value, _ = winreg.QueryValueEx(key, "ProcessorNameString")
            return str(value).strip() or None
    except (OSError, ImportError):
        return None


def _windows_gpu_names() -> list[str]:
    if sys.platform != "win32":
        return []
    try:
        import winreg

        names: list[str] = []
        root_path = r"SYSTEM\CurrentControlSet\Control\Video"
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, root_path) as root_key:
            index = 0
            while True:
                try:
                    adapter_guid = winreg.EnumKey(root_key, index)
                except OSError:
                    break
                index += 1
                try:
                    with winreg.OpenKey(root_key, adapter_guid) as adapter_key:
                        value_index = 0
                        while True:
                            try:
                                child = winreg.EnumKey(adapter_key, value_index)
                            except OSError:
                                break
                            value_index += 1
                            try:
                                with winreg.OpenKey(adapter_key, child) as child_key:
                                    driver_desc, _ = winreg.QueryValueEx(child_key, "DriverDesc")
                            except OSError:
                                continue
                            name = str(driver_desc).strip()
                            if name and name not in names:
                                names.append(name)
                except OSError:
                    continue
        return names
    except (OSError, ImportError):
        return []


def _command_output(command: list[str]) -> str | None:
    if not shutil.which(command[0]):
        return None
    try:
        completed = subprocess.run(
            command,
            check=False,
            capture_output=True,
            text=True,
            timeout=15,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    output = (completed.stdout or completed.stderr).strip()
    return output or None


def _torch_info() -> dict[str, Any]:
    try:
        import torch
    except ImportError:
        return {
            "installed": False,
            "cuda_available": False,
            "rocm_available": False,
            "mps_available": False,
        }

    return {
        "installed": True,
        "version": torch.__version__,
        "cuda_available": bool(torch.cuda.is_available()),
        "cuda_version": torch.version.cuda,
        "cuda_device_count": int(torch.cuda.device_count()),
        "rocm_available": bool(getattr(torch.version, "hip", None)),
        "rocm_version": getattr(torch.version, "hip", None),
        "mps_available": bool(
            getattr(getattr(torch.backends, "mps", None), "is_available", lambda: False)()
        ),
        "threads": int(torch.get_num_threads()),
    }


def collect_environment() -> dict[str, Any]:
    disk = shutil.disk_usage(SERVICE_ROOT)
    memory = _windows_memory() if sys.platform == "win32" else None
    if memory is None:
        try:
            page_size = os.sysconf("SC_PAGE_SIZE")
            physical_pages = os.sysconf("SC_PHYS_PAGES")
            memory = {"total_gb": round(page_size * physical_pages / 1024**3, 2)}
        except (AttributeError, OSError, ValueError):
            memory = None

    gpu_names = _windows_gpu_names()
    nvidia_smi = _command_output(
        [
            "nvidia-smi",
            "--query-gpu=name,memory.total,driver_version",
            "--format=csv,noheader",
        ]
    )
    rocm_smi = _command_output(["rocm-smi", "--showproductname"])
    torch_info = _torch_info()

    if torch_info["cuda_available"]:
        recommendation = (
            "A CUDA-accelerated PyTorch device is available. Verify model size, "
            "activation memory, and batch size before starting full fine-tuning."
        )
    elif torch_info["rocm_available"]:
        recommendation = (
            "A ROCm-accelerated PyTorch build is available. Verify GPU compatibility "
            "and memory before starting full fine-tuning."
        )
    else:
        recommendation = (
            "No PyTorch CUDA/ROCm accelerator is available. Use this machine for "
            "dataset validation, unit tests, and small CPU smoke tests; use a remote "
            "NVIDIA CUDA or supported ROCm GPU for full Prism2 fine-tuning."
        )

    return {
        "host": {
            "os": platform.platform(),
            "machine": platform.machine(),
            "python": platform.python_version(),
            "python_executable": sys.executable,
        },
        "cpu": {
            "name": _windows_cpu_name() or platform.processor() or "unknown",
            "logical_processors": os.cpu_count(),
        },
        "memory": memory,
        "gpu": {
            "windows_driver_names": gpu_names,
            "nvidia_smi": nvidia_smi,
            "rocm_smi": rocm_smi,
        },
        "disk": {
            "service_root": str(SERVICE_ROOT),
            "free_gb": round(disk.free / 1024**3, 2),
            "total_gb": round(disk.total / 1024**3, 2),
        },
        "torch": torch_info,
        "recommendation": recommendation,
    }


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Inspect training hardware and PyTorch availability.")
    parser.add_argument("--json-out", help="Optional path for the JSON report.")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    report = collect_environment()
    text = json.dumps(report, ensure_ascii=True, indent=2)
    if args.json_out:
        output_path = Path(args.json_out).expanduser().resolve()
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_text(text + "\n", encoding="utf-8")
        print("Training environment report written.")
    else:
        print(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
