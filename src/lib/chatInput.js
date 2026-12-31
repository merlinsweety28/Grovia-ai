export function shouldSendChatOnEnter(event, text, isBusy = false) {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.nativeEvent?.isComposing || event.keyCode === 229) {
    return false;
  }
  event.preventDefault();
  return !isBusy && Boolean(String(text || "").trim());
}
