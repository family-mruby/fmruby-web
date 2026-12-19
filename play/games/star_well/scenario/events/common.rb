# Methods every event of this game can call.

# A resting place in the well: the text, then everyone standing is well.
def rest_here(text)
  say text
  recover
  se :heal
end
