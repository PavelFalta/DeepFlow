import logging
import sys
from pathlib import Path

# Create a logs directory if it doesn't exist
log_dir = Path("logs")
log_dir.mkdir(exist_ok=True)

# Define a standard log format
log_format = logging.Formatter(
    fmt="%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S"
)

def get_logger(name: str) -> logging.Logger:
    """
    Returns a configured logger instance.
    Logs to both the console (for Docker) and a local app.log file.
    """
    logger = logging.getLogger(name)
    
    # Only configure handlers if they haven't been configured already
    if not logger.handlers:
        logger.setLevel(logging.INFO)

        # 1. Console Handler (Standard Output / Docker Logs)
        console_handler = logging.StreamHandler(sys.stdout)
        console_handler.setFormatter(log_format)
        logger.addHandler(console_handler)

        # 2. File Handler (Optional persistent logs file)
        file_handler = logging.FileHandler(log_dir / "app.log")
        file_handler.setFormatter(log_format)
        logger.addHandler(file_handler)

    return logger
