/** Saves a file from memory to the person's device. The browser link is created, clicked and removed straight away. */
export function saveFile(bytes: Uint8Array<ArrayBuffer>, name: string, type: string): void {
  const file = new File([bytes], name, { type });
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
