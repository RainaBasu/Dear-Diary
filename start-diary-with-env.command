#!/bin/zsh
# Double-click this file to: open VS Code, start the Python environment, then start the diary.

# 1. Python environment (edit the line that matches your setup)
source "$HOME/Desktop/venv/venv/bin/activate"

# 2. Open the project in VS Code
open -a "Visual Studio Code" "/Users/rainabaasu/Documents/soft-place"

# 3. Make sure Node is on the PATH, then start the diary (opens the browser)
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "/Users/rainabaasu/Documents/soft-place" && ./start-diary.sh
