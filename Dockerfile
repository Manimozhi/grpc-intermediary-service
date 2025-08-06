# Use a Node.js base image
FROM node:18-slim

# Set the working directory
WORKDIR /app

# Copy package.json and package-lock.json (if you have one)
# to install dependencies
COPY package*.json ./

# Install dependencies
RUN npm install

# Copy the rest of your application code
COPY . .

# Expose the port that the application will listen on
# Cloud Run provides this via the PORT environment variable
ENV PORT 8080
EXPOSE 8080


# Command to run the application
CMD ["node", "index.js"]