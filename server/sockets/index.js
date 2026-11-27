const initializeSocket = (io) => {
  io.on("connection", (socket) => {
    console.log(`Player connected: ${socket.id}`);

    socket.on("disconnect", (reason) => {
      console.log(`Player disconnected: ${socket.id}`, reason);
    });
  });
};

export default initializeSocket;
